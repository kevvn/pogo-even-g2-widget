import os from 'node:os';

function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) {
        return info.address;
      }
    }
  }
  return '127.0.0.1';
}

const ip = getLanIp();
const port = process.env.PORT || 5173;
const baseUrl = `http://${ip}:${port}/`;

console.log(`Local LAN URL: ${baseUrl}`);
console.log(`Local Widget API: http://${ip}:${port}/api/widget`);
console.log('');
console.log('1) Point widget/manifest.json to your LAN API for on-device Widget Preview:');
console.log(`   npm run endpoint -- --url http://${ip}:${port}/api/widget`);
console.log('2) Start dev server:');
console.log('   npm run dev');
console.log('3) Generate QR code for Even App (Profile -> Developer hub -> Widget preview):');
console.log(`   npx evenhub qr --url "${baseUrl}"`);
