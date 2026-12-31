// Sprite sintético y determinista: evita la red y no versiona material de terceros.
export function spriteSvg(id) {
  const tono = (id * 47) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
<circle cx="48" cy="50" r="34" fill="hsl(${tono} 60% 55%)"/><path d="M20 30 L34 8 L42 28Z M76 30 L62 8 L54 28Z" fill="hsl(${tono} 60% 40%)"/>
<circle cx="37" cy="46" r="5" fill="#111"/><circle cx="59" cy="46" r="5" fill="#111"/></svg>`;
}
