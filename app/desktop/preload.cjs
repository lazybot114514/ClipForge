const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('clipforgeDesktop', {
  isDesktop: true,
  platform: process.platform,
  storageRoot: 'D:\\antigravity\\ClipForge\\data',
});
