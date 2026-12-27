import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {stat} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const home = os.homedir();
const directory = process.env.MODELFIT_GGUF_DIR ||
  path.join(home, 'Documents', 'Codex', 'ModelFit', 'models');
const binary = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const candidates = process.env.MODELFIT_LLAMA_SERVER
  ? [process.env.MODELFIT_LLAMA_SERVER]
  : [path.join(home, '.docker', 'bin', 'inference', binary),
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)
      .map(dir => path.join(dir, binary))];

async function isFile(file) {
  try { return (await stat(file)).isFile(); }
  catch { return false; }
}

export async function fallbackModel(id) {
  const gguf = path.join(directory, id.replace(':', '-') + '.gguf');
  if (!(await isFile(gguf))) return null;
  for (const executable of candidates) {
    if (await isFile(executable)) return {executable, gguf};
  }
  return null;
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const {port} = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

let running = false;
let activeChild;
process.once('exit', () => activeChild?.kill());

export async function runFallback(config, prompt) {
  if (running) throw Error('llama.cpp is already processing another request.');
  running = true;
  let child;
  let failure;
  let diagnostics = '';
  try {
    const port = await freePort();
    const token = randomUUID();
    const args = ['--model', config.gguf, '--host', '127.0.0.1', '--port', String(port),
      '--api-key', token, '--ctx-size', '2048', '--parallel', '1', '--no-warmup',
      '--gpu-layers', process.env.MODELFIT_GPU_LAYERS || '99'];
    if (process.env.MODELFIT_LLAMA_DEVICE) args.push('--device', process.env.MODELFIT_LLAMA_DEVICE);
    child = spawn(config.executable, args, {windowsHide:true, stdio:['ignore','ignore','pipe']});
    activeChild = child;
    child.once('error', error => { failure = error.message; });
    child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-2200); });
    const url = 'http://127.0.0.1:' + port;
    const headers = {Authorization:'Bearer ' + token, 'Content-Type':'application/json'};
    const deadline = Date.now() + 45000;
    let healthy = false;
    while (Date.now() < deadline && child.exitCode === null && !failure) {
      try {
        const response = await fetch(url + '/health', {headers, signal:AbortSignal.timeout(1500)});
        if (response.ok) { healthy = true; break; }
      } catch {}
      await delay(350);
    }
    if (!healthy || child.exitCode !== null) {
      console.error('llama.cpp startup:', failure || diagnostics);
      throw Error('llama.cpp could not load the model. Check the ModelFit terminal for details.');
    }
    const response = await fetch(url + '/v1/chat/completions', {
      method:'POST', headers, signal:AbortSignal.timeout(180000),
      body:JSON.stringify({messages:[{role:'user',content:prompt}], max_tokens:256}),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error?.message || 'llama.cpp inference failed.');
    const reply = result.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) throw Error('llama.cpp returned no text.');
    return {reply, runtime:'llama.cpp'};
  } finally {
    if (child && child.exitCode === null) child.kill();
    activeChild = undefined;
    running = false;
  }
}
