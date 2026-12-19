"use strict";
const viewportStyles=[
  ['线框','M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M3 17l9-5 9 5M12 2v10'],
  ['实体','M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M13 13l7-4v7l-7 4z'],
  ['渲染','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M6 11a6 6 0 0 1 5-5M8 19c7 0 11-4 11-11']
 ];

// All Liver tools use the same 24-unit stroke grid. Names and shortcuts stay accessible.
const liverIcons={
 expression:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M8 9v1m8-1v1M8 14q4 5 8 0',
 logo:'M12 2 3 7l9 5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5',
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
 reset:'M3 4v6h6M3 10a9 9 0 1 1 1 7',edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4',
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
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',liverIcons[key]);svg.append(path);return svg
}
function lvTool(el,key,hint,label=''){
 el.title=hint;el.setAttribute('aria-label',hint);el.replaceChildren(lvIcon(key));
 if(label)el.append(label);return el
}
