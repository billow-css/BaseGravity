"use strict";
const viewportStyles=[
  ['线框','M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M3 17l9-5 9 5M12 2v10'],
  ['实体','M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M13 13l7-4v7l-7 4z'],
  ['渲染','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M6 11a6 6 0 0 1 5-5M8 19c7 0 11-4 11-11']
 ];

// Shared workspace tools use the same 24-unit stroke grid.
const liverIcons={
 cube:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
 compass:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM16 8l-2.4 5.6L8 16l2.4-5.6Z',
 up:'M6 15l6-6 6 6',
 down:'M6 9l6 6 6-6',
 next:'M9 6l6 6-6 6',
 more:[4,12,20].map(x=>'M'+(x-.8)+' 12a.8.8 0 1 0 1.6 0 .8.8 0 1 0-1.6 0').join(''),
 export:'M12 15V3M7 8l5-5 5 5M4 13v7h16v-7',
 import:'M12 3v12M7 10l5 5 5-5M4 14v6h16v-6',
 eye:'M2 12Q12-3 22 12 12 27 2 12ZM15.2 12a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 1 1 6.4 0Z',
 grid:'M3 3h18v18H3ZM3 9h18M3 15h18M9 3v18M15 3v18',
 floor:'M2 15l6-8h8l6 8v2H2zM4 12h16M12 7v9',
 camera:'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
 film:'M3 5h12v14H3ZM15 10l6-4v12l-6-4Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2M2 12h2M12 20v2M20 12h2M5 5l1.5 1.5M5 19l1.5-1.5M19 5l-1.5 1.5M19 19l-1.5-1.5',
 aim:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
 cross:'M3 12h18M12 3v18M6 9l-3 3 3 3M18 9l3 3-3 3M9 6l3-3 3 3M9 18l3 3 3-3',
 mouse:'M4 3l16 7-7 2 5 5-3 3-5-5-2 6Z',
 rotate:'M3 9V4m0 5h5M3 9a9 9 0 1 1 1 8',
 scale:'M14 3h7v7m0-7-9 9M9 5H3v16h16v-6',
 code:'M7 6l-5 6 5 6M17 6l5 6-5 6M14 4l-4 16',
 track:'M3 5h12v4H3ZM7 15h14v4H7Z',
 diamond:'M12 3l9 9-9 9-9-9Z',
 prev:'M19 5 9 12 19 19ZM5 5v14',
 loop:'M4 12V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 12v3a3 3 0 0 1-3 3H4M7 15l-3 3 3 3',
 terminal:'M4 6l6 6-6 6m9 0h7',
 minus:'M5 12h14',
 checkCircle:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM7.5 12l3 3 6-6',
 run:'M15 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM4 10l4-3 5 1 2 4 5 1M12 8l-3 6 6 2 1 6M9 14l-3 5H2',
 nodes:'M3 3h7v6H3ZM14 15h7v6h-7ZM6 9v9h8',
 send:'M2 11 22 2l-8 20-3-8ZM11 14 22 2',
 split:'M3 4h18v16H3ZM12 4v16',
 stop:'M5 5h14v14H5Z',
 bottom:'M3 4h18v16H3ZM3 13h18',
 stroll:'M14 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM6 13V9l5-2 4 1 3 5 3 1M12 8l-2 6 4 2 1 6M10 14l-2 6-3 2',
 palm:'M7 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 1 1 3 0v7-6a1.5 1.5 0 1 1 3 0v7-4a1.5 1.5 0 1 1 3 0v6c0 5-2.3 8-7 8-3 0-4.5-.9-6.5-3.5L2 13.4a1.8 1.8 0 0 1 2.7-2.2L7 14',
 wave:'M6.7 14.2 4 9a1.4 1.4 0 1 1 2.5-1.2L9 12 5.9 5.8a1.4 1.4 0 0 1 2.5-1.3l3.2 6-2.5-5a1.4 1.4 0 0 1 2.5-1.3l2.5 5-1.4-2.9a1.4 1.4 0 0 1 2.5-1.2l3.7 7.4a6.9 6.9 0 0 1-10.5 8L3 16a1.6 1.6 0 0 1 1.9-2.5l2 1ZM18 2q3 1.7 4 5M2 19q1.5 2.6 4 3',
 reach:'M3 14h3l3-3a5 5 0 0 1 3-1h3a1.5 1.5 0 0 1 0 3h-3M15 13l5-2a1.6 1.6 0 0 1 1.6 2.7L15 19a3 3 0 0 1-2.5.5L6 18H3M2 13h3v7H2zM11 5h9M17 2l3 3-3 3',
 hug:'M15 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM7 21l.5-6.7L2 10a1.5 1.5 0 0 1 2-2.2l5 3.1h6l5-3.1a1.5 1.5 0 0 1 2 2.2l-5.5 4.3.5 6.7M12 16c-2.4-2.4-4.8.6 0 3.1 4.8-2.5 2.4-5.5 0-3.1Z',
 nod:'M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0ZM8 12l2 1m4-1 2-1M11 16q2 .8 3-.6M2 3v5M0.5 6.5 2 8l1.5-1.5M22 15v5m-1.5-1.5L22 20l1.5-1.5',
 unchain:'M9 15l6-6M10 6l2-2a5.65 5.65 0 0 1 8 8l-2 2M14 18l-2 2a5.65 5.65 0 0 1-8-8l2-2M7 2v3M2 7h3M17 22v-3M22 17h-3',
 eyeOff:'M2 2l20 20M9 5q8-2 13 7l-3 4M5 8l-3 4q5 9 14 6M9 9a4 4 0 0 0 6 6',
 mouseDevice:'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0ZM5 10h14M12 2v8',

 expression:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M8 9v1m8-1v1M8 14q4 5 8 0',
 logo:'M12 2 3 7l9 5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5',
 pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
 colliders:'M3 4h11v11H3ZM9 15a6 6 0 1 1 12 0 6 6 0 1 1-12 0Z',
 full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
 exit:'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6',
 character:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
 part:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z',
 bone:'M15 3a3 3 0 0 1 5 1 3 3 0 0 1 0 6l-2-.3-8.3 8.3.3 2a3 3 0 0 1-6 0 3 3 0 0 1 0-6l2 .3L14.3 6 14 5a3 3 0 0 1 1-2Z',
 physics:'M2 12h4l3-8 5 16 3-8h5',
 mesh:'M3 6 12 2 21 6 20 18 12 22 4 18 3 6Zm0 0 9 6 9-6M12 2v10L4 18m8-6 8 6m-8-6v10',
 chain:'M9 15 15 9M10 6l2-2a5.65 5.65 0 0 1 8 8l-2 2M14 18l-2 2a5.65 5.65 0 0 1-8-8l2-2',
 soft:'M3 8q4-5 9 0t9 0M3 13q4-5 9 0t9 0M3 18q4-5 9 0t9 0',
 accessory:'M4 8 8 3h8l5 5-9 13L3 8h18M9 8l3 13 3-13-3-5-3 5',
 plus:'M12 5v14M5 12h14', search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
 undo:'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',redo:'M15 5l6 6-6 6m6-6H10a6 6 0 0 0-6 6v2',
 close:'M6 6l12 12M6 18 18 6',maximize:'M4 4h16v16H4z',restore:'M8 4h12v12h-4M4 8h12v12H4z',
 save:'M4 3h12l5 5v13H3V3h1ZM7 3v6h9V3M7 21v-8h10v8',
 focus:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
 home:'M3 10 12 3l9 7M5 9v12h14V9M10 21v-7h4v7',
 play:'M6 4 20 12 6 20Z',pause:'M8 5v14m8-14v14',step:'M5 5 15 12 5 19ZM19 5v14',
 reset:'M3 4v6h6M3 10l3-4a8.5 8.5 0 1 1-1 11',edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4',
 trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 left:'M3 4h18v16H3ZM9 4v16',right:'M3 4h18v16H3Zm12 0v16',
 sliders:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zm6 6h4v4h-4zm-6 6h4v4H7z',
 check:'M4 13l5 5L20 6',info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5',
 arrow:'M5 12h14m-7-7 7 7-7 7',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l4 2',
 folder:'M3 5h7l2 3h9v12H3zM3 11h18',copy:'M9 9h12v12H9zM5 15H3V3h12v2',gravity:'M12 3v13M6 10l6 6 6-6M4 21h16',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3'
};
function lvIcon(key){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','lvIcon');
 svg.setAttribute('data-icon',key);svg.setAttribute('width','16');svg.setAttribute('height','16');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',liverIcons[key]);svg.append(path);return svg
}
function lvTool(el,key,hint,label=''){
 el.title=hint;el.setAttribute('aria-label',hint);el.replaceChildren(lvIcon(key));
 if(label)el.append(label);return el
}
