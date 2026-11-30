import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

export function createShell(screen, send, onResize) {
  const terminal = new Terminal({
    fontFamily: '"IBM Plex Mono", Menlo, monospace',
    fontSize: 13,
    lineHeight: 1.2,
    cursorBlink: true,
    scrollback: 2000,
    disableStdin: true,
    theme: {
      background: '#151110', foreground: '#f6e1d2', cursor: '#ff9a53',
      selectionBackground: '#74472c', green: '#a9bd82', yellow: '#ffc180',
    },
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.open(screen);
  terminal.textarea.setAttribute('aria-label', 'Guest Linux shell');
  terminal.onResize(onResize);
  terminal.onData(send);
  // Keep ordinary Ctrl+C and Ctrl+V for the guest. Copy uses the shifted
  // shortcut or Command on Mac. Command+V uses the browser paste event.
  terminal.attachCustomKeyEventHandler(event => {
    const key = event.key.toLowerCase();
    if (!(event.metaKey || (event.ctrlKey && event.shiftKey))) return true;
    if (key === 'v') {
      if (!event.metaKey && event.type === 'keydown' && navigator.clipboard) {
        event.preventDefault();
        navigator.clipboard.readText().then(text=>terminal.paste(text)).catch(() => {});
      }
      return false;
    }
    if (key !== 'c') return true;
    if (event.type === 'keydown' && terminal.hasSelection() && navigator.clipboard) {
      navigator.clipboard.writeText(terminal.getSelection()).catch(() => {});
      event.preventDefault();
    }
    return false;
  });
  function resize() {
    if (screen.clientWidth && screen.clientHeight) fit.fit();
  }
  new ResizeObserver(resize).observe(screen);
  document.fonts.ready.then(resize);
  resize();
  return {terminal, resize};
}
