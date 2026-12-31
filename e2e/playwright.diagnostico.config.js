// Ejecuta los defectos conocidos SIN la marca de fallo esperado: salen en rojo, con diff, captura y traza.
process.env.MOSTRAR_FALLOS = "1";
const { default: base } = await import("./playwright.config.js");
export default { ...base, outputDir: "./test-results/diagnostico" };
