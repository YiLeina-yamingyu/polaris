'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('tq', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  onState: (callback) => subscribe('state:push', callback),
  onNavigate: (callback) => subscribe('navigate', callback),
  unit: {
    verify: (stageId, unitId, answer) => ipcRenderer.invoke('unit:verify', { stageId, unitId, answer }),
    undo: (stageId, unitId) => ipcRenderer.invoke('unit:undo', { stageId, unitId })
  },
  trial: {
    start: (stageId) => ipcRenderer.invoke('trial:start', { stageId }),
    cancel: (stageId) => ipcRenderer.invoke('trial:cancel', { stageId }),
    reply: (stageId, text) => ipcRenderer.invoke('trial:reply', { stageId, text })
  },
  challenge: {
    start: (stageId, threshold) => ipcRenderer.invoke('challenge:start', { stageId, threshold }),
    hint: (recordId, index) => ipcRenderer.invoke('challenge:hint', { recordId, index }),
    submit: (recordId, answer) => ipcRenderer.invoke('challenge:submit', { recordId, answer }),
    tick: () => ipcRenderer.invoke('challenge:tick')
  },
  settings: {
    set: (patch) => ipcRenderer.invoke('settings:set', patch),
    saveKey: (apiKey) => ipcRenderer.invoke('settings:api-key', { apiKey }),
    clearKey: () => ipcRenderer.invoke('settings:api-key-clear')
  },
  app: {
    openData: () => ipcRenderer.invoke('app:open-data'),
    openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
    quit: () => ipcRenderer.invoke('app:quit')
  },
  update: {
    state: () => ipcRenderer.invoke('update:state'),
    check: () => ipcRenderer.invoke('update:check'),
    apply: () => ipcRenderer.invoke('update:apply'),
    onStatus: (callback) => subscribe('update:status', callback)
  }
});
