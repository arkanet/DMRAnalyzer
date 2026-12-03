'use strict';
const $ = id => document.getElementById(id);
let chosen = null;
function showFile(file) {
  chosen = file || null;
  $('file-name').textContent = chosen ? chosen.name + ' · ' + (chosen.size / 1048576).toFixed(2) + ' MiB' : 'Nessun file selezionato';
  $('error').hidden = true;
}
$('capture-file').addEventListener('change', event => showFile(event.target.files[0]));
$('manual').addEventListener('change', event => { $('manual-fields').hidden = !event.target.checked; });
for (const type of ['dragenter', 'dragover']) $('drop-zone').addEventListener(type, event => { event.preventDefault(); $('drop-zone').classList.add('drag'); });
for (const type of ['dragleave', 'drop']) $('drop-zone').addEventListener(type, event => { event.preventDefault(); $('drop-zone').classList.remove('drag'); });
$('drop-zone').addEventListener('drop', event => { if (event.dataTransfer.files.length !== 1) return fail('Seleziona un solo ZIP o log. Raggruppa più log in uno ZIP.'); showFile(event.dataTransfer.files[0]); });
function fail(message) { $('error').textContent = message; $('error').hidden = false; }
function options() {
  const out = {profile: $('profile').value};
  if ($('frequency').value) out.frequency_mhz = $('frequency').value;
  if ($('manual').checked) {
    out.plan = {first_lcn: $('first-lcn').value, base_mhz: $('base').value, step_khz: $('step').value};
    if ($('plan-network').value.trim()) out.plan_network = $('plan-network').value.trim().toUpperCase();
  }
  return out;
}
$('demo').addEventListener('click', async () => {
  try { const response = await fetch('/demo.zip'); if (!response.ok) throw Error(); showFile(new File([await response.blob()], 'DMRAnalyzer_demo.zip', {type:'application/zip'})); }
  catch { fail('Esempio non disponibile. Riprova dopo aver riavviato il server.'); }
});
$('upload-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!chosen) return fail('Seleziona prima uno ZIP o un log SDRTrunk.');
  if (chosen.size > 128 * 1048576) return fail('Il file supera 128 MiB. Comprimi i log in uno ZIP o suddividi la cattura.');
  if (!/\.(zip|log|txt)$/i.test(chosen.name)) return fail('Formato non supportato: scegli .zip, .log o .txt.');
  $('analyze').disabled = $('demo').disabled = true;
  $('error').hidden = true; $('progress').hidden = false; $('progress').value = 0;
  $('status').textContent = 'Caricamento sul server locale…';
  const request = new XMLHttpRequest();
  request.open('POST', '/api/analyze');
  request.setRequestHeader('Content-Type', 'application/octet-stream');
  request.setRequestHeader('X-Upload-Name', encodeURIComponent(chosen.name));
  request.setRequestHeader('X-Analysis-Options', JSON.stringify(options()));
  request.upload.onprogress = event => { if (event.lengthComputable) $('progress').value = event.loaded / event.total * 100; };
  request.upload.onload = () => { $('progress').removeAttribute('value'); $('status').textContent = 'Analisi dei messaggi e controllo CRC in corso…'; };
  const done = () => { $('analyze').disabled = $('demo').disabled = false; $('progress').hidden = true; $('status').textContent = ''; };
  request.onload = () => {
    done();
    let response;
    try { response = JSON.parse(request.responseText); } catch { return fail('Risposta non valida dal server locale.'); }
    if (request.status !== 200) return fail(response.error || 'Analisi non completata.');
    if (!/^\/reports\/[a-f0-9-]+\.html$/.test(response.report_url)) return fail('Percorso del rapporto non valido.');
    window.location.assign(response.report_url);
  };
  request.onerror = () => { done(); fail('Connessione al server locale interrotta. Verifica che DMRAnalyzer sia ancora aperto.'); };
  request.send(chosen);
});
