/** Carl as the Magi magpie, on the duck's 32 x 28 grid with its part classes. The wing takes --duck. `{id}` is made unique per copy. */
export const MAGPIE = `
<defs>
    <linearGradient id="{id}k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4452"/><stop offset=".45" stop-color="#1c1a20"/><stop offset="1" stop-color="#08080a"/></linearGradient>
    <linearGradient id="{id}t" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#3a0a6a"/><stop offset=".45" stop-color="#6d3be0"/><stop offset=".8" stop-color="#a98bff"/><stop offset="1" stop-color="#e2c9ff"/></linearGradient>
    <radialGradient id="{id}w" cx=".55" cy=".45" r=".6"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#eeeaf6"/><stop offset="1" stop-color="#c9c3dc"/></radialGradient>
    <linearGradient id="{id}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:color-mix(in oklab, var(--duck) 70%, #fff)"/><stop offset=".55" style="stop-color:var(--duck)"/><stop offset="1" style="stop-color:color-mix(in oklab, var(--duck) 62%, #14002a)"/></linearGradient>
  </defs>
  <g class="duck-rock" style="--bill:#d78700">
    <g class="duck-feet">
      <g class="duck-foot duck-foot-b"><path d="M18.6 22.6l.5 3.6"/><path d="M17.3 27.6l1.9-1.3 2 1.3q-2 .6-3.9 0z"/></g>
      <g class="duck-foot duck-foot-a"><path d="M15 22.4l-.2 3.8"/><path d="M13 27.6l1.9-1.3 2 1.3q-2 .6-3.9 0z"/></g>
    </g>
    <g class="duck-tail">
      <path fill="url(#{id}t)" d="M11.6 16.4L2.4 3.6C1.7 2.6 2.4 1.7 3.4 2.4l11.2 10.8z"/>
      <path fill="none" stroke="rgba(255,255,255,0.18)" stroke-width=".3" stroke-linecap="round" d="M12.4 14.6L3.2 3"/>
    </g>
    <path fill="url(#{id}k)" d="M9.6 15.6c1.6-3.2 5.6-4.6 9.4-4.2 3.6.4 6.2 2.6 6.2 5.8 0 3.6-3.2 6-7.6 6-5 0-9.4-2.8-8-7.6z"/>
    <path fill="url(#{id}w)" d="M16.4 13.6c2.2-.8 4.6-.2 5.6 1.4.8 1.4-.2 2.6-2 2.8-2 .2-4-.4-4.8-1.6-.6-1-.2-2.2 1.2-2.6z"/>
    <ellipse fill="#fff" opacity=".22" cx="14.6" cy="13.3" rx="2.6" ry=".6" transform="rotate(-14 14.6 13.3)"/>
    <g class="duck-wing">
      <path fill="url(#{id}p)" d="M22.6 17.2c-2-1.2-6.4-1.4-10.4.2-1.4.6-2.6 1.2-4 1.4 2.4 1.8 6.6 3 10.4 2.6 2.6-.2 4.2-1.8 4-4.2z"/>
      <path fill="none" stroke="rgba(255,255,255,0.18)" stroke-width=".3" stroke-linecap="round" d="M10.6 18.8c2 .5 4.4.6 6.6.2M12.6 20.2c1.8.3 3.6.3 5.4 0"/>
    </g>
    <g class="duck-head">
      <path fill="url(#{id}k)" d="M19.4 13.6c-.4-2.2-.2-3.6.4-4.8l5.8 1.2c-.6 1.6-.8 3 0 4.4z"/>
      <circle fill="url(#{id}k)" cx="23.4" cy="8.6" r="4.8"/>
      <ellipse fill="#fff" opacity=".22" cx="22.4" cy="5.2" rx="2.4" ry=".7" transform="rotate(-10 22.4 5.2)"/>
      <path class="duck-bill" d="M27.6 7.4c1.4.1 2.9.6 4.1 1.5.3.2.2.5-.1.6-1.3.5-2.8.7-4.1.6-.4-.9-.4-1.8.1-2.7z"/>
      <g class="duck-eye">
        <ellipse cx="25" cy="7.9" rx="1.25" ry="1.35" fill="#f4f1fa"/>
        <circle cx="25.25" cy="8" r=".72" fill="#09070c"/>
        <circle cx="25.5" cy="7.6" r=".26" fill="#fff"/>
      </g>
    </g>
  </g>
`;
