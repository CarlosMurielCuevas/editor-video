const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const path = require('path')
const ffmpeg = require('fluent-ffmpeg')
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path
const ffprobePath = require('@ffprobe-installer/ffprobe').path

ffmpeg.setFfmpegPath(ffmpegPath)
ffmpeg.setFfprobePath(ffprobePath)

let mainWindow

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#1a1a1a',
    titleBarStyle: 'hidden',
    frame: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true
    }
  })

  mainWindow.loadFile('src/index.html')
}

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Abrir archivos de video
ipcMain.handle('open-file-dialog', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Videos', extensions: ['mp4', 'avi', 'mov', 'mkv', 'webm'] },
      { name: 'Audio', extensions: ['mp3', 'wav', 'aac', 'm4a'] }
    ]
  })
  return result.filePaths
})

// Obtener info del video con FFmpeg
ipcMain.handle('get-video-info', async (event, filePath) => {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) reject(err)
      else resolve(metadata)
    })
  })
})

// Controles de ventana
ipcMain.on('minimize-window', () => mainWindow.minimize())
ipcMain.on('maximize-window', () => {
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  else mainWindow.maximize()
})
ipcMain.on('close-window', () => mainWindow.close())

// Exportar video
ipcMain.handle('export-video', async (event, exportData) => {
  const { clips, outputPath, format, resolution, quality } = exportData

  return new Promise((resolve, reject) => {
    const command = ffmpeg()

    // Añadir inputs
    clips.forEach(clip => {
      command.input(clip.path)
    })

    // Configurar según hardware (Ryzen 3 3200U = usar CPU)
    const presets = {
      fast: { preset: 'ultrafast', crf: 28 },
      balanced: { preset: 'medium', crf: 23 },
      quality: { preset: 'slow', crf: 18 }
    }

    const selectedPreset = presets[quality] || presets.balanced

    // Resolución
    const resolutions = {
      '480p': '854x480',
      '720p': '1280x720',
      '1080p': '1920x1080',
      '4k': '3840x2160'
    }

    const scale = resolutions[resolution] || resolutions['1080p']

    command
      .videoCodec('libx264')
      .audioCodec('aac')
      .outputOptions([
        `-preset ${selectedPreset.preset}`,
        `-crf ${selectedPreset.crf}`,
        `-vf scale=${scale}`,
        '-movflags +faststart',
        '-threads 4'
      ])
      .output(outputPath)
      .on('progress', (progress) => {
        event.sender.send('export-progress', progress)
      })
      .on('end', () => resolve({ success: true }))
      .on('error', (err) => reject(err))
      .run()
  })
})

// Elegir ruta de exportación
ipcMain.handle('save-file-dialog', async () => {
  const result = await dialog.showSaveDialog(mainWindow, {
    filters: [{ name: 'Video', extensions: ['mp4'] }],
    defaultPath: 'exportado.mp4'
  })
  return result.filePath
})