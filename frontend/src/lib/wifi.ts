/** Text of a QR code that joins a phone to the Wi-Fi. */
export const wifiQr = (ssid: string, password?: string): string => {
  const escape = (text: string) => text.replace(/([\\;,:"])/g, '\\$1');
  return password ? `WIFI:T:WPA;S:${escape(ssid)};P:${escape(password)};;` : `WIFI:T:nopass;S:${escape(ssid)};;`;
};
