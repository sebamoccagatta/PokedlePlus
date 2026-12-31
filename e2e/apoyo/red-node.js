// Guardia de red del lado Node: ningún handler puede abrir una conexión fuera de loopback.
import net from "node:net";

const LOCALES = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);
const original = net.Socket.prototype.connect;

if (!original.conGuardia) {
  const conGuardia = function (...args) {
    const primero = Array.isArray(args[0]) ? args[0][0] : args[0];
    const opciones = typeof primero === "object" && primero ? primero : { port: primero, host: args[1] };
    const host = typeof opciones.host === "string" ? opciones.host : "localhost";
    if (!opciones.path && !LOCALES.has(host)) {
      throw new Error(`RED_INESPERADA: una prueba intentó conectarse a ${host}`);
    }
    return original.apply(this, args);
  };
  conGuardia.conGuardia = true;
  net.Socket.prototype.connect = conGuardia;
}
