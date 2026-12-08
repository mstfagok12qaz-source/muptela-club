// Arayüz (renderer) ile ana süreç arasındaki güvenli köprü.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('posNative', {
  isNative: true,
  info: () => ipcRenderer.invoke('app:info'),
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  exportData: (data) => ipcRenderer.invoke('data:export', data),
  importData: () => ipcRenderer.invoke('data:import'),
  printers: () => ipcRenderer.invoke('printers:list'),
  printHtml: (opts) => ipcRenderer.invoke('print:html', opts),
  printRaw: (opts) => ipcRenderer.invoke('print:raw', opts),
  fetchImage: (url) => ipcRenderer.invoke('cloud:fetchImage', url),
  importMenu: (opts) => ipcRenderer.invoke('cloud:importMenu', opts),
  toggleFullscreen: () => ipcRenderer.invoke('app:fullscreen'),
  quit: () => ipcRenderer.invoke('app:quit'),
});
