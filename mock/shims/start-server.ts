// Request helpers a server function might ask for. There is no request
// here; cookies live in memory for the life of the page.
const jar = new Map<string, string>();
export const getCookie = (name: string) => jar.get(name);
export const setCookie = (name: string, value: string) => { jar.set(name, value); };
export const deleteCookie = (name: string) => { jar.delete(name); };
export const getRequest = () => new Request(location.origin + '/');
export const getWebRequest = getRequest;
export const getRequestHeader = (_n: string) => undefined;
export const getRequestIP = () => '127.0.0.1';
export const setResponseHeader = () => {};
export const setResponseStatus = () => {};
