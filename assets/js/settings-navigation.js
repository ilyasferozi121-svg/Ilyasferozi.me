// A single section menu serves both desktop sidebar and native mobile drawer.
// Callers retain ownership of content, forms, routing and unsaved-change guards.
let sequence = 0;
const activeDrawers = new WeakMap();
const paths = {menu:'M4 6h16M4 12h16M4 18h16',close:'m6 6 12 12M18 6 6 18',collapse:'m14 5-7 7 7 7',expand:'m10 5 7 7-7 7',section:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'};

/**
 * Items: {id,label,icon?,group?,href?,onSelect?}. The global callback receives
 * (id,item,event); per-item callbacks receive (event,item). Selection closes
 * the drawer BEFORE invoking callbacks; callers can then focus their heading.
 * Links without callbacks and modified link clicks use ordinary navigation.
 */
export function createSettingsNavigation({host,shell,title='Settings',storageKey='settings-navigation',items=[],activeId,onSelect}={}) {
  if (!host?.ownerDocument || !shell?.classList) throw new TypeError('Provide a settings navigation host and shell.');
  const doc=host.ownerDocument,win=doc.defaultView,media=win.matchMedia('(max-width: 1023px)');
  const prefix='settings-navigation-'+(++sequence),originalChildren=[...host.childNodes];
  const originalAvailableHeight=host.style.getPropertyValue('--settings-nav-available-height');
  const hadShellClass=shell.classList.contains('settings-shell'),hadHostClass=host.classList.contains('settings-nav-host');
  let disposed=false,openState=false,collapsed=false,current=activeId,entries=[],titleText='';
  let returnFocus,scrollState,inertState=[],revealFrame=0;
  const nodes=new Map();
  try {collapsed=win.localStorage.getItem(storageKey)==='collapsed';} catch {}
  function node(tag,cls,text='') {const result=doc.createElement(tag);result.className=cls;if(text)result.textContent=text;return result;}
  function icon(path) {
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg'),shape=doc.createElementNS('http://www.w3.org/2000/svg','path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');shape.setAttribute('d',path);svg.append(shape);return svg;
  }
  function button(cls,label,path) {const result=node('button',cls);result.type='button';result.setAttribute('aria-label',label);result.title=label;result.append(icon(path));return result;}
  const mobileBar=node('div','settings-mobile-bar');
  const mobileToggle=button('settings-mobile-toggle settings-nav-trigger','',paths.menu);
  mobileToggle.append(node('span','settings-mobile-menu-label','Menu'));
  mobileToggle.setAttribute('aria-haspopup','dialog');mobileToggle.setAttribute('aria-controls',prefix+'-drawer');mobileToggle.setAttribute('aria-expanded','false');
  const mobileCurrent=node('span','settings-mobile-current');mobileBar.append(mobileToggle,mobileCurrent);
  const desktopHeader=node('div','settings-desktop-header'),desktopTitle=node('span','settings-nav-title');
  const desktopToggle=button('settings-desktop-toggle','Collapse sidebar',paths.collapse);
  desktopToggle.setAttribute('aria-controls',prefix+'-menu');desktopHeader.append(desktopTitle,desktopToggle);
  const menu=node('nav','settings-nav-content');menu.id=prefix+'-menu';
  const dialog=node('dialog','settings-drawer settings-nav-dialog');dialog.id=prefix+'-drawer';dialog.setAttribute('aria-labelledby',prefix+'-title');
  const drawerHeader=node('div','settings-drawer-header'),drawerTitle=node('h2','settings-drawer-title');drawerTitle.id=prefix+'-title';
  const closeButton=button('settings-drawer-close','Close navigation',paths.close);drawerHeader.append(drawerTitle,closeButton);dialog.append(drawerHeader);
  host.replaceChildren(mobileBar,desktopHeader,menu);host.classList.add('settings-nav-host');shell.classList.add('settings-shell');doc.body.append(dialog);
  function setTitle(value) {
    titleText=String(value||'Settings');desktopTitle.textContent=drawerTitle.textContent=titleText;menu.setAttribute('aria-label',titleText);
    mobileToggle.setAttribute('aria-label','Open '+titleText+' navigation');mobileToggle.title='Open '+titleText+' navigation';
    closeButton.setAttribute('aria-label','Close '+titleText+' navigation');closeButton.title='Close navigation';
    mobileCurrent.textContent=entries.find(item=>item.id===current)?.label||titleText;
  }
  function applyCollapse() {
    const desktopCollapsed=!media.matches&&collapsed;
    shell.classList.toggle('is-settings-collapsed',desktopCollapsed);host.classList.toggle('is-settings-collapsed',desktopCollapsed);
    desktopToggle.setAttribute('aria-expanded',String(!collapsed));const label=collapsed?'Expand sidebar':'Collapse sidebar';
    desktopToggle.setAttribute('aria-label',label);desktopToggle.title=label;desktopToggle.replaceChildren(icon(collapsed?paths.expand:paths.collapse));
  }
  function setActive(id) {
    current=id;for(const[key,element]of nodes){if(key===id)element.setAttribute('aria-current','page');else element.removeAttribute('aria-current');}
    mobileCurrent.textContent=entries.find(item=>item.id===id)?.label||titleText;
    scheduleReveal();
  }
  function selected(event,item) {
    if(item.href&&(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button>0))return;
    if(item.disabled){event.preventDefault();return;}
    const callback=typeof item.onSelect==='function'?()=>item.onSelect(event,item):typeof onSelect==='function'?()=>onSelect(item.id,item,event):null;
    if(callback)event.preventDefault();close({restoreFocus:false});if(callback)callback();else setActive(item.id);
  }
  function setItems(values,selectedId=current) {
    if(disposed)return;entries=Array.isArray(values)?values.filter(item=>item&&typeof item.id==='string'&&typeof item.label==='string'):[];
    const focusedId=openState?doc.activeElement?.dataset?.settingsId:'';nodes.clear();menu.replaceChildren();let lastGroup='';
    for(const item of entries){
      if(nodes.has(item.id))continue;
      if(item.group&&item.group!==lastGroup){menu.append(node('div','settings-nav-group',String(item.group)));lastGroup=item.group;}
      const element=node(item.href?'a':'button','settings-nav-item');element.dataset.settingsId=item.id;element.setAttribute('aria-label',item.label);element.title=item.label;
      if(item.href)element.href=item.href;else element.type='button';
      if(item.disabled){if(item.href)element.setAttribute('aria-disabled','true');else element.disabled=true;}
      element.append(icon(item.icon||paths.section),node('span','settings-nav-label',item.label));
      const tooltip=node('span','settings-nav-tooltip',item.label);tooltip.setAttribute('aria-hidden','true');element.append(tooltip);
      element.addEventListener('click',event=>selected(event,item));
      element.addEventListener('pointerenter',()=>positionTooltip(element));
      element.addEventListener('focus',()=>positionTooltip(element));
      menu.append(element);nodes.set(item.id,element);
    }
    mobileToggle.disabled=nodes.size===0;setActive(selectedId);
    if(openState){const target=nodes.get(focusedId)||nodes.get(current)||closeButton;target.focus({preventScroll:true});scheduleReveal(target.dataset.settingsId);}
  }
  function lockBackground() {
    const body=doc.body;
    scrollState={x:win.scrollX,y:win.scrollY,htmlOverflow:doc.documentElement.style.overflow,overflow:body.style.overflow,position:body.style.position,top:body.style.top,left:body.style.left,width:body.style.width};
    doc.documentElement.style.overflow='hidden';Object.assign(body.style,{overflow:'hidden',position:'fixed',top:-scrollState.y+'px',left:-scrollState.x+'px',width:'100%'});
    inertState=[...body.children].filter(element=>element!==dialog).map(element=>({element,inert:element.inert}));
    for(const{element}of inertState)element.inert=true;
  }
  function unlockBackground() {
    for(const{element,inert}of inertState)element.inert=inert;inertState=[];
    if(!scrollState)return;const state=scrollState;scrollState=null;doc.documentElement.style.overflow=state.htmlOverflow;
    Object.assign(doc.body.style,{overflow:state.overflow,position:state.position,top:state.top,left:state.left,width:state.width});win.scrollTo(state.x,state.y);
  }
  function open() {
    if(disposed||openState||!media.matches||!nodes.size)return;
    activeDrawers.get(doc)?.close({restoreFocus:false});
    returnFocus=doc.activeElement instanceof win.HTMLElement&&doc.activeElement!==doc.body?doc.activeElement:mobileToggle;
    dialog.append(menu);try{dialog.showModal();}catch{host.append(menu);return;}
    openState=true;activeDrawers.set(doc,api);mobileToggle.setAttribute('aria-expanded','true');lockBackground();
    const target=nodes.get(current)||nodes.values().next().value||closeButton;target.focus({preventScroll:true});revealItem(target,dialog);scheduleReveal(target.dataset.settingsId);
  }
  function close({restoreFocus=true}={}) {
    if(!openState)return;openState=false;if(dialog.open)dialog.close();host.append(menu);mobileToggle.setAttribute('aria-expanded','false');unlockBackground();
    if(activeDrawers.get(doc)===api)activeDrawers.delete(doc);
    if(restoreFocus){const target=returnFocus?.isConnected&&!returnFocus.inert?returnFocus:mobileToggle;target.focus({preventScroll:true});}
    returnFocus=null;
  }
  // Scroll only the menu container. Global scrollIntoView would also move the
  // editor/background and can place the active item under the sticky header.
  function revealItem(element,container){
    if(!element||!container.clientHeight)return;
    const box=element.getBoundingClientRect(),bounds=container.getBoundingClientRect();
    const header=container===dialog?drawerHeader:desktopHeader;
    const top=Math.max(bounds.top+container.clientTop,header.getBoundingClientRect().bottom)+8;
    const bottom=bounds.top+container.clientTop+container.clientHeight-8;
    if(box.top<top)container.scrollTop+=box.top-top;
    else if(box.bottom>bottom)container.scrollTop+=box.bottom-bottom;
  }
  function fitSidebar(){
    if(media.matches){host.style.removeProperty('--settings-nav-available-height');return;}
    const top=host.getBoundingClientRect().top;
    const stickyTop=Number.parseFloat(win.getComputedStyle(host).top)||20;
    const available=Math.max(0,win.innerHeight-Math.max(0,top,stickyTop)-20);
    host.style.setProperty('--settings-nav-available-height',available+'px');
  }
  function pageLayoutChanged(){scheduleReveal();}
  function scheduleReveal(id=current){
    if(revealFrame)win.cancelAnimationFrame(revealFrame);
    revealFrame=win.requestAnimationFrame(()=>{
      revealFrame=0;if(disposed)return;fitSidebar();
      if(openState)revealItem(nodes.get(id)||nodes.get(current),dialog);
      else if(!media.matches)revealItem(nodes.get(id)||nodes.get(current),host);
      repositionTooltips();
    });
  }
  function positionTooltip(element){
    if(media.matches||!collapsed)return;
    const tooltip=element.querySelector('.settings-nav-tooltip'),box=element.getBoundingClientRect(),bounds=host.getBoundingClientRect();
    tooltip.style.left=Math.min(bounds.right+10,win.innerWidth-100)+'px';tooltip.style.top=(box.top+box.height/2)+'px';
    tooltip.style.maxWidth=Math.max(80,win.innerWidth-bounds.right-24)+'px';
    tooltip.style.visibility=box.bottom<bounds.top||box.top>bounds.bottom?'hidden':'';
  }
  function repositionTooltips(){for(const element of nodes.values())if(element===doc.activeElement||element.matches(':hover'))positionTooltip(element);}
  function viewportChanged(){
    const focusedNavigation=host.contains(doc.activeElement)||dialog.contains(doc.activeElement);
    if(openState)close({restoreFocus:false});applyCollapse();
    if(focusedNavigation)(media.matches?mobileToggle:nodes.get(current)||desktopToggle).focus({preventScroll:true});scheduleReveal();
  }
  function cancel(event){event.preventDefault();close();}
  function nativeClose(){if(openState&&!dialog.open)close();}
  function backdrop(event){if(event.target!==dialog)return;const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)close();}
  function trapFocus(event){
    if(event.key!=='Tab'||!openState)return;
    const controls=[...dialog.querySelectorAll('a[href]:not([aria-disabled="true"]),button:not([disabled]),[tabindex="0"]')].filter(element=>element.getClientRects().length);
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&(doc.activeElement===first||!dialog.contains(doc.activeElement))){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&(doc.activeElement===last||!dialog.contains(doc.activeElement))){event.preventDefault();first?.focus();}
  }
  function toggleDesktop(){if(media.matches)return;collapsed=!collapsed;try{win.localStorage.setItem(storageKey,collapsed?'collapsed':'expanded');}catch{}applyCollapse();}
  function dispose(){
    if(disposed)return;close({restoreFocus:false});disposed=true;if(revealFrame)win.cancelAnimationFrame(revealFrame);media.removeEventListener('change',viewportChanged);win.removeEventListener('resize',pageLayoutChanged);win.removeEventListener('scroll',pageLayoutChanged);host.removeEventListener('scroll',repositionTooltips);
    dialog.removeEventListener('cancel',cancel);dialog.removeEventListener('close',nativeClose);dialog.removeEventListener('click',backdrop);dialog.removeEventListener('keydown',trapFocus);
    mobileToggle.removeEventListener('click',open);closeButton.removeEventListener('click',closeClick);desktopToggle.removeEventListener('click',toggleDesktop);dialog.remove();menu.replaceChildren();nodes.clear();entries=[];host.replaceChildren(...originalChildren);
    host.classList.remove('is-settings-collapsed');shell.classList.remove('is-settings-collapsed');if(originalAvailableHeight)host.style.setProperty('--settings-nav-available-height',originalAvailableHeight);else host.style.removeProperty('--settings-nav-available-height');if(!hadHostClass)host.classList.remove('settings-nav-host');if(!hadShellClass)shell.classList.remove('settings-shell');
  }
  const closeClick=()=>close();
  const api={setItems,setActive,setTitle,open,close,dispose,get isOpen(){return openState;},get isCollapsed(){return collapsed;}};
  mobileToggle.addEventListener('click',open);desktopToggle.addEventListener('click',toggleDesktop);closeButton.addEventListener('click',closeClick);
  dialog.addEventListener('cancel',cancel);dialog.addEventListener('close',nativeClose);dialog.addEventListener('click',backdrop);dialog.addEventListener('keydown',trapFocus);media.addEventListener('change',viewportChanged);win.addEventListener('resize',pageLayoutChanged);win.addEventListener('scroll',pageLayoutChanged,{passive:true});host.addEventListener('scroll',repositionTooltips);
  setTitle(title);setItems(items,activeId);applyCollapse();return api;
}
