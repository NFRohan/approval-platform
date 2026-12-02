// Modules for talking to the outside world (mail, directory, push,
// sockets). The mock has no outside world: anything that reaches one of
// these fails as an unreachable server would, and the app already
// handles that.
function unavailable(): never { throw new Error('Not available in the mock'); }
const stub: any = new Proxy(function () {}, {
  get: (_t, k) => (k === '__esModule' ? false : k === 'default' ? stub : unavailable),
  apply: unavailable,
  construct: unavailable,
});
export default stub;
export const createTransport = unavailable;
export const Client = class { constructor() { unavailable(); } };
export const setVapidDetails = () => {};
export const sendNotification = unavailable;
export const generateVAPIDKeys = () => ({ publicKey: '', privateKey: '' });
export const lookup = unavailable;
export const resolve = unavailable;
export const request = unavailable;
export const get = unavailable;
export const connect = unavailable;
export const createConnection = unavailable;
export const Socket = class { constructor() { unavailable(); } };
export const isIP = () => 0;
export const isIPv4 = () => false;
export const isIPv6 = () => false;
export const resolve4 = unavailable;
export const resolve6 = unavailable;
export const Agent = class {};
