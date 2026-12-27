const $ = id => document.getElementById(id);
const number = value => Number.isFinite(value) ? value.toFixed(1) + ' GiB' : 'Unknown';
let state;
let selected;
let reading = false;
let feedback = '';

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

async function api(path, body) {
  const response = await fetch(path, body ? {method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {});
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Request failed.');
  return data;
}

function card(label, value, note) {
  const node = element('div', undefined, 'metric');
  node.append(element('small',label),element('strong',value),element('span',note));
  return node;
}

function render() {
  const {host, models, online} = state;
  $('runtime').textContent = online ? '● Ollama online' : '○ Ollama offline';
  $('runtime').classList.toggle('online', online);
  $('hardware').replaceChildren(
    card('Processor',host.cpu.trim(),host.threads + ' logical cores'),
    card('System memory',number(host.ram),number(host.ramFree) + ' available'),
    card('NVIDIA GPU',host.gpus[0]?.name || 'Not detected',
      host.gpus[0] ? number(host.gpus[0].free) + ' free / ' + number(host.gpus[0].total) : 'CPU estimates available'),
    card('Model drive',number(host.disk),'Free storage')
  );
  const notice = $('notice');
  notice.replaceChildren();
  if (!online) {
    const link = element('a','Get Ollama');
    link.href = 'https://ollama.com/download';
    link.target = '_blank';
    link.rel = 'noopener';
    notice.append(state.models.some(model => model.fallbackReady)
      ? 'Ollama is offline. Models marked llama.cpp ready can still run. '
      : 'Start Ollama to download models, or configure a local GGUF for llama.cpp. ',link);
  }
  if (feedback) notice.append(element('div',feedback));
  const visible = models.filter(model => !$('fits').checked || model.fit.endsWith('fit'));
  $('models').replaceChildren(...visible.map(model => {
    const item = element('article',undefined,'model');
    const top = element('div',undefined,'model-top');
    const title = element('h3',model.name + ' ');
    title.append(element('small',model.size));
    top.append(title,element('span',model.fit,'pill' + (model.fit.endsWith('fit') ? ' good' : '')));
    const actions = element('div',undefined,'actions');
    const button = element('button',model.installed ? 'Run model →' : '↓ Download');
    button.disabled = !model.installed && (!online || model.fit === 'Disk space low');
    button.onclick = model.installed ? () => openRunner(model) : () => download(model,button);
    actions.append(button);
    if (model.fallbackReady) actions.append(element('small','llama.cpp ready'));
    if (model.job && !model.installed) {
      actions.append(element('small',model.job.error || model.job.status +
        (model.job.progress == null ? '' : ' · ' + model.job.progress + '%')));
    }
    item.append(top,element('p',model.use),element('div',
      model.disk + ' GB download · ' + model.memory + ' GiB estimated memory','details'),actions);
    return item;
  }));
  if (!visible.length) $('models').append(element('p','No models fit the current memory headroom.'));
}

async function refresh() {
  if (reading) return;
  reading = true;
  $('scan').disabled = true;
  try {
    state = await api('/api/status');
    render();
    $('scanned').textContent = 'Scanned ' + new Date().toLocaleTimeString();
  } catch (error) {
    $('notice').textContent = error.message;
  } finally {
    reading = false;
    $('scan').disabled = false;
  }
}

async function download(model, button) {
  button.disabled = true;
  try {
    const result = await api('/api/pull',{model:model.id});
    feedback = model.id + ' · ' + result.status;
  } catch (error) {
    feedback = error.message;
  }
  await refresh();
}

function openRunner(model) {
  selected = model;
  $('runner-title').textContent = model.name + ' ' + model.size;
  $('reply').textContent = '';
  $('runner').showModal();
}

$('prompt-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('send').disabled = true;
  $('reply').textContent = 'Running locally…';
  try {
    const data = await api('/api/chat',{model:selected.id,prompt:$('prompt').value});
    $('reply').textContent = data.reply ? data.runtime + '\n\n' + data.reply
      : 'The model returned an empty response.';
  } catch (error) {
    $('reply').textContent = error.message;
  } finally {
    $('send').disabled = false;
  }
});

$('fits').onchange = () => { if (state) render(); };
$('scan').onclick = refresh;
refresh();
setInterval(() => {
  if (state?.models.some(model => model.job && !model.installed
    && !['Download failed','Installed'].includes(model.job.status))) refresh();
}, 1800);
