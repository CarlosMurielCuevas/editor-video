const { ipcRenderer } = require('electron')
const path = require('path')

// Estado global
const state = {
  mediaItems: [],
  clips: { v1: [], v2: [], a1: [], a2: [] },
  selectedClip: null,
  selectedMedia: null,
  isPlaying: false,
  currentTime: 0,
  zoom: 1,
  pixelsPerSecond: 100,
  activeTool: 'select'
}

// Elementos del DOM
const previewVideo = document.getElementById('preview-video')
const previewPlaceholder = document.getElementById('preview-placeholder')
const mediaList = document.getElementById('media-list')
const timecode = document.getElementById('timecode')
const playhead = document.getElementById('playhead')
const tracksArea = document.getElementById('tracks-area')

// ─── CONTROLES DE VENTANA ───────────────────────────────
document.getElementById('btn-minimize').onclick = () => ipcRenderer.send('minimize-window')
document.getElementById('btn-maximize').onclick = () => ipcRenderer.send('maximize-window')
document.getElementById('btn-close').onclick = () => ipcRenderer.send('close-window')

// ─── IMPORTAR MEDIOS ────────────────────────────────────
document.getElementById('btn-import').onclick = async () => {
  const filePaths = await ipcRenderer.invoke('open-file-dialog')
  for (const filePath of filePaths) {
    await addMediaItem(filePath)
  }
}

async function addMediaItem(filePath) {
  try {
    const info = await ipcRenderer.invoke('get-video-info', filePath)
    const videoStream = info.streams.find(s => s.codec_type === 'video')
    const audioStream = info.streams.find(s => s.codec_type === 'audio')
    const duration = info.format.duration || 0

    const item = {
      id: Date.now() + Math.random(),
      path: filePath,
      name: path.basename(filePath),
      duration: parseFloat(duration),
      width: videoStream ? videoStream.width : 0,
      height: videoStream ? videoStream.height : 0,
      fps: videoStream ? evalFPS(videoStream.r_frame_rate) : 0,
      hasVideo: !!videoStream,
      hasAudio: !!audioStream
    }

    state.mediaItems.push(item)
    renderMediaList()
  } catch (err) {
    console.error('Error al cargar el archivo:', err)
  }
}

function evalFPS(fpsStr) {
  if (!fpsStr) return 0
  const parts = fpsStr.split('/')
  return parts.length === 2 ? Math.round(parts[0] / parts[1]) : parseFloat(fpsStr)
}

function renderMediaList() {
  if (state.mediaItems.length === 0) {
    mediaList.innerHTML = `
      <div class="media-empty">
        <span>⬡</span>
        <p>Importa clips para empezar</p>
      </div>`
    return
  }

  mediaList.innerHTML = state.mediaItems.map(item => `
    <div class="media-item ${state.selectedMedia?.id === item.id ? 'selected' : ''}"
         data-id="${item.id}"
         draggable="true">
      <div class="media-item-name">${item.name}</div>
      <div class="media-item-info">
        ${item.hasVideo ? `${item.width}x${item.height} · ${item.fps}fps · ` : ''}
        ${formatTime(item.duration)}
      </div>
    </div>
  `).join('')

  // Eventos de los items
  mediaList.querySelectorAll('.media-item').forEach(el => {
    el.onclick = () => selectMedia(el.dataset.id)
    el.ondblclick = () => addToTimeline(el.dataset.id)
    el.ondragstart = (e) => {
      e.dataTransfer.setData('mediaId', el.dataset.id)
    }
  })
}

function selectMedia(id) {
  state.selectedMedia = state.mediaItems.find(m => m.id == id)
  renderMediaList()

  if (state.selectedMedia) {
    previewVideo.src = state.selectedMedia.path
    previewVideo.style.display = 'block'
    previewPlaceholder.style.display = 'none'
    showProperties(state.selectedMedia)
  }
}

// ─── PROPIEDADES ────────────────────────────────────────
function showProperties(item) {
  const props = document.getElementById('properties-content')
  props.innerHTML = `
    <div class="prop-group">
      <div class="prop-label">Nombre</div>
      <div class="prop-value">${item.name}</div>
    </div>
    <div class="prop-group">
      <div class="prop-label">Duración</div>
      <div class="prop-value">${formatTime(item.duration)}</div>
    </div>
    ${item.hasVideo ? `
    <div class="prop-group">
      <div class="prop-label">Resolución</div>
      <div class="prop-value">${item.width} x ${item.height}</div>
    </div>
    <div class="prop-group">
      <div class="prop-label">FPS</div>
      <div class="prop-value">${item.fps}</div>
    </div>` : ''}
    <div class="prop-group">
      <div class="prop-label">Ruta</div>
      <div class="prop-value" style="font-size:9px;word-break:break-all">${item.path}</div>
    </div>
  `
}

// ─── TIMELINE ───────────────────────────────────────────
function addToTimeline(id) {
  const media = state.mediaItems.find(m => m.id == id)
  if (!media) return

  const trackId = media.hasVideo ? 'v1' : 'a1'
  const track = state.clips[trackId]
  const lastClip = track[track.length - 1]
  const startTime = lastClip ? lastClip.startTime + lastClip.duration : 0

  const clip = {
    id: Date.now() + Math.random(),
    mediaId: media.id,
    name: media.name,
    startTime,
    duration: media.duration,
    trackId,
    type: media.hasVideo ? 'video' : 'audio'
  }

  state.clips[trackId].push(clip)
  renderTimeline()
}

function renderTimeline() {
  const tracks = ['v1', 'v2', 'a1', 'a2']
  tracks.forEach(trackId => {
    const trackEl = document.getElementById(`track-${trackId}`)
    // Limpiar clips anteriores pero mantener otros elementos
    trackEl.querySelectorAll('.clip').forEach(c => c.remove())

    state.clips[trackId].forEach(clip => {
      const el = document.createElement('div')
      el.className = `clip ${clip.type === 'audio' ? 'audio' : ''} ${state.selectedClip?.id === clip.id ? 'selected' : ''}`
      el.dataset.clipId = clip.id
      el.style.left = `${clip.startTime * state.pixelsPerSecond * state.zoom}px`
      el.style.width = `${clip.duration * state.pixelsPerSecond * state.zoom}px`
      el.innerHTML = `<div class="clip-label">${clip.name}</div>`

      el.onclick = (e) => {
        e.stopPropagation()
        selectClip(clip.id)
      }

      // Drag para mover clips
      makeDraggable(el, clip)

      trackEl.appendChild(el)
    })
  })

  renderRuler()
}

function selectClip(id) {
  const allClips = Object.values(state.clips).flat()
  state.selectedClip = allClips.find(c => c.id == id)
  renderTimeline()

  if (state.selectedClip) {
    const media = state.mediaItems.find(m => m.id == state.selectedClip.mediaId)
    if (media) showProperties(media)
  }
}

function makeDraggable(el, clip) {
  let startX, startLeft

  el.onmousedown = (e) => {
    if (state.activeTool !== 'select') return
    e.preventDefault()
    startX = e.clientX
    startLeft = clip.startTime * state.pixelsPerSecond * state.zoom

    const onMove = (e) => {
      const dx = e.clientX - startX
      const newLeft = Math.max(0, startLeft + dx)
      clip.startTime = newLeft / (state.pixelsPerSecond * state.zoom)
      el.style.left = `${newLeft}px`
    }

    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      renderTimeline()
    }

    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }
}

// ─── REGLA DEL TIMELINE ─────────────────────────────────
function renderRuler() {
  const ruler = document.getElementById('timeline-ruler')
  const totalSeconds = 120
  let html = ''

  for (let i = 0; i <= totalSeconds; i += 5) {
    const x = i * state.pixelsPerSecond * state.zoom
    html += `<div style="position:absolute;left:${x}px;top:0;height:100%;border-left:1px solid #333;padding-left:3px;font-size:9px;color:#666;line-height:20px">${formatTime(i)}</div>`
  }

  ruler.style.width = `${totalSeconds * state.pixelsPerSecond * state.zoom}px`
  ruler.innerHTML = html
}

// ─── DROP EN TRACKS ─────────────────────────────────────
document.querySelectorAll('.track').forEach(trackEl => {
  trackEl.ondragover = (e) => e.preventDefault()
  trackEl.ondrop = (e) => {
    e.preventDefault()
    const mediaId = e.dataTransfer.getData('mediaId')
    const media = state.mediaItems.find(m => m.id == mediaId)
    if (!media) return

    const rect = trackEl.getBoundingClientRect()
    const x = e.clientX - rect.left
    const startTime = x / (state.pixelsPerSecond * state.zoom)
    const trackId = trackEl.dataset.track

    const clip = {
      id: Date.now() + Math.random(),
      mediaId: media.id,
      name: media.name,
      startTime: Math.max(0, startTime),
      duration: media.duration,
      trackId,
      type: media.hasVideo ? 'video' : 'audio'
    }

    state.clips[trackId].push(clip)
    renderTimeline()
  }
})

// ─── CONTROLES DE REPRODUCCIÓN ──────────────────────────
document.getElementById('btn-play').onclick = togglePlay
document.getElementById('btn-prev').onclick = () => seekTo(0)
document.getElementById('btn-next').onclick = () => seekTo(previewVideo.duration || 0)
document.getElementById('btn-rewind').onclick = () => seekTo(Math.max(0, previewVideo.currentTime - 5))
document.getElementById('btn-forward').onclick = () => seekTo(Math.min(previewVideo.duration || 0, previewVideo.currentTime + 5))

function togglePlay() {
  const btn = document.getElementById('btn-play')
  if (previewVideo.paused) {
    previewVideo.play()
    btn.textContent = '⏸'
    state.isPlaying = true
  } else {
    previewVideo.pause()
    btn.textContent = '▶'
    state.isPlaying = false
  }
}

function seekTo(time) {
  previewVideo.currentTime = time
  updateTimecode(time)
  updatePlayhead(time)
}

previewVideo.ontimeupdate = () => {
  updateTimecode(previewVideo.currentTime)
  updatePlayhead(previewVideo.currentTime)
}

previewVideo.onended = () => {
  document.getElementById('btn-play').textContent = '▶'
  state.isPlaying = false
}

function updateTimecode(seconds) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  const f = Math.floor((seconds % 1) * 30)
  timecode.textContent = `${pad(h)}:${pad(m)}:${pad(s)}:${pad(f)}`
}

function updatePlayhead(seconds) {
  const x = seconds * state.pixelsPerSecond * state.zoom
  playhead.style.left = `${x + 80}px`
}

// Click en el timeline para mover el playhead
tracksArea.onclick = (e) => {
  if (e.target.classList.contains('clip')) return
  const rect = tracksArea.getBoundingClientRect()
  const x = e.clientX - rect.left
  const time = x / (state.pixelsPerSecond * state.zoom)
  seekTo(Math.max(0, time))
}

// ─── ZOOM ────────────────────────────────────────────────
document.getElementById('zoom-in').onclick = () => {
  state.zoom = Math.min(4, state.zoom + 0.25)
  document.getElementById('zoom-level').textContent = `${Math.round(state.zoom * 100)}%`
  renderTimeline()
}

document.getElementById('zoom-out').onclick = () => {
  state.zoom = Math.max(0.25, state.zoom - 0.25)
  document.getElementById('zoom-level').textContent = `${Math.round(state.zoom * 100)}%`
  renderTimeline()
}

// ─── HERRAMIENTAS ────────────────────────────────────────
document.getElementById('tool-select').onclick = () => setTool('select')
document.getElementById('tool-cut').onclick = () => setTool('cut')
document.getElementById('tool-hand').onclick = () => setTool('hand')

function setTool(tool) {
  state.activeTool = tool
  document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'))
  document.getElementById(`tool-${tool}`).classList.add('active')
}

// ─── UTILS ──────────────────────────────────────────────
function formatTime(seconds) {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${pad(m)}:${pad(s)}`
}

function pad(n) {
  return String(Math.floor(n)).padStart(2, '0')
}

// ─── INIT ────────────────────────────────────────────────
renderTimeline()

// ─── EXPORTACIÓN ────────────────────────────────────────
document.getElementById('menu-export').onclick = () => {
  const allClips = Object.values(state.clips).flat()
  if (allClips.length === 0) {
    alert('Añade clips al timeline antes de exportar')
    return
  }
  document.getElementById('modal-export').style.display = 'flex'
}

document.getElementById('modal-close').onclick = () => {
  document.getElementById('modal-export').style.display = 'none'
}

document.getElementById('btn-export-start').onclick = async () => {
  const resolution = document.getElementById('export-resolution').value
  const quality = document.getElementById('export-quality').value

  // Elegir ruta de guardado
  const outputPath = await ipcRenderer.invoke('save-file-dialog')
  if (!outputPath) return

  // Recopilar clips del timeline en orden
  const allClips = Object.values(state.clips)
    .flat()
    .sort((a, b) => a.startTime - b.startTime)
    .map(clip => {
      const media = state.mediaItems.find(m => m.id == clip.mediaId)
      return {
        path: media.path,
        startTime: clip.startTime,
        duration: clip.duration
      }
    })

  // Mostrar progreso
  const progressEl = document.getElementById('export-progress')
  const progressFill = document.getElementById('progress-fill')
  const progressText = document.getElementById('progress-text')
  const btnExport = document.getElementById('btn-export-start')

  progressEl.style.display = 'block'
  btnExport.disabled = true
  btnExport.textContent = 'Exportando...'

  // Escuchar progreso
  ipcRenderer.on('export-progress', (event, progress) => {
    const percent = progress.percent ? Math.round(progress.percent) : 0
    progressFill.style.width = `${percent}%`
    progressText.textContent = `Exportando... ${percent}% — ${progress.currentKbps || 0} kbps`
  })

  try {
    await ipcRenderer.invoke('export-video', {
      clips: allClips,
      outputPath,
      format: 'mp4',
      resolution,
      quality
    })

    progressFill.style.width = '100%'
    progressText.textContent = '✅ Exportación completada'
    btnExport.textContent = '✅ Completado'

    setTimeout(() => {
      document.getElementById('modal-export').style.display = 'none'
      progressEl.style.display = 'none'
      progressFill.style.width = '0%'
      btnExport.disabled = false
      btnExport.textContent = '🎬 Exportar'
      ipcRenderer.removeAllListeners('export-progress')
    }, 2000)

  } catch (err) {
    progressText.textContent = `❌ Error: ${err.message}`
    btnExport.disabled = false
    btnExport.textContent = '🎬 Exportar'
    console.error('Error exportando:', err)
  }
}