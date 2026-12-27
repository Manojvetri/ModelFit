import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {readFile, statfs} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fallbackModel, runFallback} from './llama.mjs';

const exec = promisify(execFile);
const port = Number(process.env.MODELFIT_PORT || 8765);
const origin = 'http://127.0.0.1:' + port;
const ollama = 'http://127.0.0.1:11434';
const gib = 1024 ** 3;
const catalog = [
  {id:'qwen2.5:0.5b', name:'Qwen 2.5', size:'0.5B', disk:0.398, memory:1.4, use:'Quick tests and short replies', color:'mint'},
  {id:'qwen2.5:1.5b', name:'Qwen 2.5', size:'1.5B', disk:0.986, memory:2.3, use:'Everyday chat and light coding', color:'blue'},
  {id:'qwen2.5:3b', name:'Qwen 2.5', size:'3B', disk:1.9, memory:3.4, use:'Local assistants and document Q&A', color:'mint'},
  {id:'llama3.2:3b', name:'Llama 3.2', size:'3B', disk:2.0, memory:3.6, use:'Summaries and general chat', color:'blue'},
  {id:'qwen2.5:7b', name:'Qwen 2.5', size:'7B', disk:4.7, memory:6.6, use:'Code and more demanding prompts', color:'violet'},
  {id:'qwen2.5:14b', name:'Qwen 2.5', size:'14B', disk:9.0, memory:12.0, use:'Longer answers on higher-memory systems', color:'violet'},
];

async function hardware() {
  const modelDirectory = process.env.OLLAMA_MODELS || path.join(os.homedir(), '.ollama', 'models');
  let directory = path.resolve(modelDirectory);
  let disk = null;
  while (true) {
    try { const info = await statfs(directory); disk = info.bavail * info.bsize / gib; break; }
    catch (error) {
      const parent = path.dirname(directory);
      if (parent === directory || error.code !== 'ENOENT') break;
      directory = parent;
    }
  }
  let gpus = [];
  try {
    const {stdout} = await exec('nvidia-smi', [
      '--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits',
    ], {timeout: 2500, windowsHide:true});
    gpus = stdout.trim().split(/\r?\n/).map(line => {
      const [name, total, free] = line.split(',').map(value => value.trim());
      return {name, total: Number(total) / 1024, free: Number(free) / 1024};
    }).filter(gpu => gpu.name && Number.isFinite(gpu.free) && gpu.total > 0);
  } catch {}
  const cores = os.cpus();
  return {cpu:cores[0]?.model || 'Unknown processor', threads:cores.length,
    ram:os.totalmem()/gib, ramFree:os.freemem()/gib, gpus, disk,
    os:os.platform(), arch:os.arch()};
}

function fit(model, host, installed) {
  const diskNeeded = model.disk * 1e9 / gib * 1.15;
  if (!installed && host.disk !== null && host.disk < diskNeeded) return 'Disk space low';
  if (host.gpus.some(gpu => gpu.free >= model.memory) && host.ramFree >= 1.5) return 'GPU fit';
  if (host.ramFree >= model.memory + 0.75) return 'CPU fit';
  if (host.ram >= model.memory + 2 || host.gpus.some(gpu => gpu.total >= model.memory)) return 'Memory tight';
  return 'Memory limited';
}

async function installedModels() {
  const response = await fetch(ollama + '/api/tags', {signal:AbortSignal.timeout(2000)});
  if (!response.ok) throw Error('Ollama is unavailable.');
  return (await response.json()).models.map(model => model.name);
}

const jobs = new Map();
let activePull = false;
async function pull(id) {
  const job = {status:'Pulling', progress:null};
  jobs.set(id, job);
  activePull = true;
  try {
    const response = await fetch(ollama + '/api/pull', {method:'POST',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({model:id, stream:true}),
      signal:AbortSignal.timeout(4 * 60 * 60 * 1000)});
    if (!response.ok) throw Error((await response.json()).error || 'Download failed.');
    let pending = '';
    let success = false;
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines.filter(line => line.trim())) {
        const frame = JSON.parse(line);
        if (frame.error) throw Error(frame.error);
        success ||= frame.status === 'success';
        job.status = frame.status || job.status;
        if (frame.total > 0) job.progress = Math.min(100, Math.round(frame.completed / frame.total * 100));
      }
    }
    if (!success && !(await installedModels()).includes(id)) throw Error('Download did not finish.');
    job.status = 'Installed';
    job.progress = 100;
  } catch (error) {
    job.status = 'Download failed';
    job.error = error.message;
  } finally {
    activePull = false;
  }
}

function send(res, code, data) {
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}

async function input(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16000) throw Error('Request is too large.');
  }
  return JSON.parse(body);
}

const routes = {'/':'index.html', '/style.css':'style.css', '/app.js':'app.js'};
const types = {'html':'text/html', 'css':'text/css', 'js':'text/javascript'};

http.createServer(async (req, res) => {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  if (!['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)) {
    return send(res, 403, {error:'Use the local dashboard URL.'});
  }
  try {
    const url = new URL(req.url, origin);
    if (req.method === 'GET' && Object.hasOwn(routes, url.pathname)) {
      const file = routes[url.pathname];
      res.writeHead(200, {'Content-Type':types[file.split('.').pop()] + '; charset=utf-8'});
      return res.end(await readFile(new URL(file, import.meta.url)));
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      const [host, installed] = await Promise.all([hardware(), installedModels().catch(() => null)]);
      const models = await Promise.all(catalog.map(async model => {
        const inOllama = installed?.includes(model.id) ?? false;
        const fallbackReady = Boolean(await fallbackModel(model.id));
        const ready = inOllama || fallbackReady;
        return {...model, installed:ready, fallbackReady, fit:fit(model,host,ready), job:jobs.get(model.id)};
      }));
      return send(res, 200, {host, online:installed !== null, models});
    }
    if (req.method !== 'POST' || !['/api/pull','/api/chat'].includes(url.pathname)) {
      return send(res,404,{error:'Route not found.'});
    }
    if (![origin, 'http://localhost:' + port].includes(req.headers.origin)
        || req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return send(res,403,{error:'Open this action from the local dashboard.'});
    }
    const body = await input(req);
    const model = catalog.find(item => item.id === body.model);
    if (!model) return send(res,400,{error:'Select a model from the catalog.'});
    const installed = await installedModels().catch(() => null);
    if (url.pathname === '/api/pull') {
      if (!installed) return send(res,503,{error:'Start Ollama on your laptop, then refresh.'});
      if (installed.includes(model.id)) return send(res,200,{status:'Installed'});
      if (activePull) return send(res,409,{error:'Another model is downloading.'});
      const host = await hardware();
      if (fit(model,host,false) === 'Disk space low') return send(res,409,{error:'Free disk space before downloading.'});
      void pull(model.id);
      return send(res,202,{status:'Download started'});
    }
    if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 4000) {
      return send(res,400,{error:'Enter a prompt of up to 4,000 characters.'});
    }
    const fallback = await fallbackModel(model.id);
    if (installed?.includes(model.id)) {
      try {
        const response = await fetch(ollama + '/api/chat',{method:'POST',
          headers:{'Content-Type':'application/json'},
          signal:AbortSignal.timeout(fallback ? 45000 : 300000),
          body:JSON.stringify({model:model.id,messages:[{role:'user',content:body.prompt}],
            stream:false,options:{num_ctx:2048,num_predict:256}})});
        const result = await response.json();
        const reply = result.message?.content;
        if (!response.ok || typeof reply !== 'string' || !reply.trim()) {
          throw Error(result.error || 'Ollama returned no text.');
        }
        return send(res,200,{reply,runtime:'Ollama'});
      } catch (error) {
        if (!fallback) return send(res,502,{error:error.message});
        console.warn('Ollama failed, switching to llama.cpp:', error.message);
      }
    }
    if (fallback) {
      try { return send(res,200,await runFallback(fallback,body.prompt)); }
      catch (error) { return send(res,502,{error:error.message}); }
    }
    return send(res,409,{error:'Download this model with Ollama or configure a local GGUF for llama.cpp.'});
  } catch (error) {
    if (res.headersSent) return res.end();
    send(res,500,{error:error.message});
  }
}).listen(port,'127.0.0.1',() => {
  console.log('ModelFit ready at ' + origin);
  if (process.argv.includes('--open') && process.platform === 'win32') {
    execFile('explorer.exe', [origin], {windowsHide:true}, () => {});
  }
});
