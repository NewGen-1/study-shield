const chooseBtn = document.getElementById('chooseBtn');
const dropChooseBtn = document.getElementById('dropChooseBtn');
const fileInput = document.getElementById('fileInput');
const dropzone = document.getElementById('dropzone');
const stage = document.getElementById('stage');
const viewerFrame = document.getElementById('viewerFrame');
const fileNameEl = document.getElementById('fileName');

let currentBlobUrl = null;

function openFile(file) {
  if (!file) return;
  if (currentBlobUrl) {
    URL.revokeObjectURL(currentBlobUrl);
  }
  currentBlobUrl = URL.createObjectURL(file);
  fileNameEl.textContent = `— ${file.name}`;
  document.title = `${file.name} — Study Shield`;
  dropzone.style.display = 'none';
  viewerFrame.src = currentBlobUrl;
  viewerFrame.classList.add('active');
}

chooseBtn.addEventListener('click', () => fileInput.click());
dropChooseBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) openFile(file);
  fileInput.value = '';
});

stage.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});

stage.addEventListener('dragleave', () => {
  dropzone.classList.remove('dragover');
});

stage.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (file) openFile(file);
});

window.addEventListener('unload', () => {
  if (currentBlobUrl) {
    URL.revokeObjectURL(currentBlobUrl);
  }
});
