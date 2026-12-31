import {
  REVISIONS,
  browserSupport,
  detectRevFromFilename,
  flashFirmwareFile,
  validateFirmwareForRevision,
} from './flasher.js';
import { initSimulator } from './simulator.js';

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
function initTabs() {
  const buttons = Array.from(document.querySelectorAll('.tab-btn'));
  const panels = Array.from(document.querySelectorAll('.tab-panel'));
  function show(name, updateHash = true) {
    for (const btn of buttons) {
      const active = btn.dataset.tab === name;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    for (const panel of panels) panel.classList.toggle('active', panel.id === `tab-${name}`);
    if (updateHash) history.replaceState(null, '', `#${name}`);
  }
  for (const btn of buttons) btn.addEventListener('click', () => show(btn.dataset.tab));
  const initial = location.hash.replace('#', '');
  show(['flasher', 'simulator'].includes(initial) ? initial : 'flasher', false);
}

// ---------------------------------------------------------------------------
// Flasher UI
// ---------------------------------------------------------------------------
function initFlasher() {
  const fileInput = document.getElementById('firmware-file');
  const dropZone = document.getElementById('drop-zone');
  const fileInfo = document.getElementById('file-info');
  const revSelect = document.getElementById('flash-rev');
  const flashBtn = document.getElementById('flash-btn');
  const logEl = document.getElementById('flash-log');
  const progressBar = document.getElementById('flash-progress-bar');
  const progressText = document.getElementById('flash-progress-text');
  const capEl = document.getElementById('flash-capabilities');
  if (!fileInput || !revSelect || !flashBtn) return;

  const support = browserSupport();
  let selectedFile = null;
  let busy = false;

  function log(message) {
    if (!logEl) return;
    const stamp = new Date().toLocaleTimeString();
    logEl.textContent += `${logEl.textContent ? '\n' : ''}[${stamp}] ${message}`;
    logEl.scrollTop = logEl.scrollHeight;
  }
  function setProgress(fraction, label) {
    const pct = Math.max(0, Math.min(100, Math.round((fraction || 0) * 100)));
    if (progressBar) progressBar.style.width = `${pct}%`;
    if (progressText) progressText.textContent = label || '';
  }
  function clearProgress() {
    setProgress(0, '');
  }
  function revValidation() {
    if (!selectedFile) return 'Choose a firmware file to flash.';
    try {
      validateFirmwareForRevision(selectedFile, revSelect.value);
      return '';
    } catch (error) {
      return error.message;
    }
  }
  function updateUi() {
    if (fileInfo) {
      if (!selectedFile) {
        fileInfo.textContent = 'No firmware uploaded yet. Upload the QMK .bin (rev1/rev2) or .uf2 (rev3).';
        fileInfo.classList.remove('error', 'ok');
      } else {
        const err = revValidation();
        const size = selectedFile.size.toLocaleString();
        fileInfo.textContent = err
          ? `${selectedFile.name} (${size} bytes): ${err}`
          : `${selectedFile.name} (${size} bytes) ready for ${revSelect.value}.`;
        fileInfo.classList.toggle('error', !!err);
        fileInfo.classList.toggle('ok', !err);
      }
    }
    if (flashBtn) flashBtn.disabled = busy || !selectedFile || !!revValidation();
    if (revSelect) revSelect.disabled = busy;
    if (fileInput) fileInput.disabled = busy;
  }
  function selectFile(file) {
    if (!file) return;
    selectedFile = file;
    const detected = detectRevFromFilename(file.name);
    if (detected) {
      revSelect.value = detected;
      log(`Detected ${detected} from filename.`);
    }
    updateUi();
  }

  // Capability banner
  if (capEl) {
    const items = [
      ['WebUSB (rev1/rev2 DFU)', support.webusb],
      ['File System Access (rev3 UF2)', support.directoryPicker],
      ['Web MIDI (simulator)', support.webMidi],
    ];
    capEl.innerHTML = items
      .map(([name, ok]) => `<span class="cap ${ok ? 'ok' : 'no'}">${ok ? '✓' : '✗'} ${name}</span>`)
      .join(' ');
  }

  revSelect.innerHTML = REVISIONS.map((rev) => {
    const suffix = rev === 'rev3' ? '.uf2 / tinyuf2' : '.bin / STM32 DFU';
    return `<option value="${rev}"${rev === 'rev2' ? ' selected' : ''}>${rev}: ${suffix}</option>`;
  }).join('');

  fileInput.addEventListener('change', () => selectFile(fileInput.files[0]));
  for (const evt of ['dragenter', 'dragover']) {
    dropZone?.addEventListener(evt, (event) => {
      event.preventDefault();
      dropZone.classList.add('dragging');
    });
  }
  for (const evt of ['dragleave', 'drop']) {
    dropZone?.addEventListener(evt, (event) => {
      event.preventDefault();
      dropZone.classList.remove('dragging');
    });
  }
  dropZone?.addEventListener('drop', (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) selectFile(file);
  });
  revSelect.addEventListener('change', updateUi);
  document.getElementById('flash-clear-log')?.addEventListener('click', () => {
    if (logEl) logEl.textContent = '';
  });

  flashBtn.addEventListener('click', async () => {
    if (busy || !selectedFile) return;
    const rev = revSelect.value;
    const err = revValidation();
    if (err) {
      log(`ERROR: ${err}`);
      return;
    }

    // Must be triggered from a user gesture: requestDevice()/showDirectoryPicker()
    // below run inside this click handler.
    busy = true;
    updateUi();
    clearProgress();
    log(`Flashing ${selectedFile.name} as ${rev}...`);
    try {
      await flashFirmwareFile(selectedFile, rev, {
        log,
        progress: (phase, fraction) => {
          const label = phase === 'erase' ? 'Erasing flash' : 'Writing firmware';
          setProgress(phase === 'write' ? 0.05 + fraction * 0.95 : fraction * 0.05, `${label} ${Math.round(fraction * 100)}%`);
          if (phase === 'write' && fraction >= 1) setProgress(1, 'Done: waiting for reboot');
        },
      });
      setProgress(1, 'Flash complete');
      log('SUCCESS: firmware flashed.');
    } catch (error) {
      const message = error?.message || String(error);
      log(`ERROR: ${message}`);
      if (error?.name === 'NotFoundError' || /No device selected/i.test(message)) {
        log('No USB device/drive was selected. Put the board in its bootloader first, then retry.');
      }
      setProgress(0, 'Flash failed');
    } finally {
      busy = false;
      updateUi();
    }
  });

  updateUi();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
initTabs();
initFlasher();
initSimulator();
