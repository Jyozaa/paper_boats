const shapes = {
  boat: '<path d="M2 10.4 6.7 18.4h10.7L22 10.4l-6.2 2.3L12 5l-4 7.7L2 10.4Zm0 0 10 5.2 10-5.2M12 5v10.6m-5.3 2.8 5.3-2.8 5.4 2.8"/>',
  pen: '<path d="m4 20 4.2-1 11-11a1.7 1.7 0 0 0 0-2.4L18.4 5a1.7 1.7 0 0 0-2.4 0L5 16l-1 4Zm10.4-13.4 3 3M4 20h15"/>',
  book: '<path d="M12 6.5v12M3.5 5.5c3.5-.9 6.5-.3 8.5 1 2-1.3 5-1.9 8.5-1v12c-3.5-.9-6.5-.3-8.5 1-2-1.3-5-1.9-8.5-1v-12Z"/>',
  mute: '<path d="M3.5 9.3h4L12 5.8v12.4l-4.5-3.5h-4V9.3Zm12 1 4 4m0-4-4 4"/>',
  sound:
    '<path d="M3.5 9.3h4L12 5.8v12.4l-4.5-3.5h-4V9.3Zm12 0c1.7 1.5 1.7 3.9 0 5.4m2.4-7.8a6.8 6.8 0 0 1 0 10.2"/>',
  info: '<circle cx="12" cy="12" r="8.4"/><path d="M12 11v5m0-8h.01"/>',
  quiet:
    '<path d="M8.8 4.5H4.5v4.3m10.7-4.3h4.3v4.3M4.5 15.2v4.3h4.3m10.7-4.3v4.3h-4.3"/><path d="M8 12c1.3-.7 2.7-.7 4 0s2.7.7 4 0"/>',
  restore:
    '<path d="M4.5 8.8h4.3V4.5m6.4 0v4.3h4.3m0 6.4h-4.3v4.3m-6.4 0v-4.3H4.5"/>',
  close: '<path d="m6.5 6.5 11 11m0-11-11 11"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  back: '<path d="M19 12H5m5-5-5 5 5 5"/>',
  plus: '<path d="M5.5 12h13M12 5.5v13"/>',
  minus: '<path d="M5.5 12h13"/>',
};

export function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${shapes[name]}</svg>`;
}

export function fillIcons(root) {
  for (const item of root.querySelectorAll("[data-icon]"))
    item.innerHTML = icon(item.dataset.icon);
}
