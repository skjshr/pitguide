const paths:Record<string,string>={
 play:'M7 4v16l13-8z',pause:'M8 5v14m8-14v14',rewind:'M5 5v14 M20 5 8 12l12 7z',
 list:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1', next:'m9 5 7 7-7 7',prev:'m15 5-7 7 7 7',
 arrow:'M3 12h17m-6-6 6 6-6 6',close:'m5 5 14 14M5 19 19 5',check:'m4 12 5 5L20 6',
 search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
 zoomIn:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5M7 10.5h7m-3.5-3.5v7',
 zoomOut:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5M7 10.5h7',
 tray:'M3 9l3-5h12l3 5v10H3zM3 10h5l2 3h4l2-3h5',
 wake:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
 full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
 flip:'M3 10a9 6 0 1 1 5 7M3 5v5h5m6-4v12',
 reset:'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
 ghost:'m12 3 10 5-10 5L2 8zm-10 9 10 5 10-5M2 16l10 5 10-5',
 cut:'M3 8l9-5 9 5v9l-9 5-9-5zM3 8l9 5 9-5m-9 5v9m-5-3V10l10-5',
 tool:'M21 5a6 6 0 0 1-7 8l-8 8a2.5 2.5 0 0 1-3-4l8-8a6 6 0 0 1 8-7l-4 4 3 3z',
 book:'M12 6Q6 3 2 5v14q4-2 10 1 5-3 10-1V5q-4-2-10 1v14',
 repeat:'M3 11V8q0-3 3-3h13l-3-3m3 3-3 3M21 13v3q0 3-3 3H5l3 3m-3-3 3-3',
 dot:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18M12 9v6m-3-3h6',
 down:'m6 9 6 6 6-6', warning:'M12 3 2 21h20zM12 9v5m0 3v.5'
}
export function icon(name:string){
 return '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="'+(name==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(name==='pause'?4:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>'
}
export function button(action:string,label:string,glyph='',style='',value='',only=false){
 return '<button class="'+style+'" data-action="'+action+'" data-value="'+value+'" title="'+label+'" aria-label="'+label+'">'+(glyph?icon(glyph):'')+(only?'':'<span>'+label+'</span>')+'</button>'
}
