const Home = '/home/user';
const parentDir = path => path==='/' ? '/' : path.slice(0,path.lastIndexOf('/')) || '/';

export function createExplorer(call, download) {
  const get = id=>document.getElementById(id);
  const panel=get('explorer'), tree=get('file-tree'), hint=get('tree-hint');
  const output=get('files-result'), upload=get('tree-upload'), fileInput=get('guest-file-input');
  const receive=get('tree-download'), refresh=get('tree-refresh');
  const directories=new Map(), expanded=new Set();
  let ready=false, locked=false, active=false, working=false, mount=0;
  let root=Home, selected={path:Home,type:'d'};

  function feedback(message='',error=false) {
    output.textContent=message;
    output.dataset.error=String(error);
  }

  function updateActions() {
    const unavailable=!ready||locked||working;
    upload.disabled=unavailable||selected.type!=='d';
    receive.disabled=unavailable||selected.type!=='f';
    refresh.disabled=unavailable;
    get('tree-path').textContent=selected.path;
    get('tree-path').title=selected.path;
  }

  function entryRow(entry) {
    const {name,path,type}=entry, folder=type==='d';
    const li=document.createElement('li');
    const row=document.createElement('button');
    row.type='button';
    row.className='tree-row';
    row.dataset.path=path;
    row.title=path;
    row.setAttribute('aria-current',String(path===selected.path));
    if(folder)row.setAttribute('aria-expanded',String(expanded.has(path)));
    const caret=document.createElement('i');
    caret.className=folder?'tree-caret':'tree-caret empty';
    caret.setAttribute('aria-hidden','true');
    const icon=document.createElement('i');
    icon.className='tree-icon '+(entry.link?'shortcut':folder?'folder':'document');
    icon.setAttribute('aria-hidden','true');
    const label=document.createElement('span');
    label.textContent=name;
    row.append(caret,icon,label);
    row.addEventListener('click',()=>select(entry,folder));
    li.append(row);
    if(folder&&expanded.has(path)){
      const group=document.createElement('ul');
      const directory=directories.get(path);
      if(!directory?.entries?.length){
        const note=document.createElement('li');
        note.className='tree-note';
        note.textContent=directory?.error || (directory?.entries?'Empty folder':'Reading…');
        group.append(note);
      }
      for(const child of directory?.entries||[]){
        group.append(entryRow({...child,path:(path==='/'?'':path)+'/'+child.name}));
      }
      li.append(group);
    }
    return li;
  }

  function render(focusPath) {
    if (!focusPath && tree.contains(document.activeElement))focusPath=document.activeElement.dataset.path;
    tree.replaceChildren();
    hint.hidden=ready;
    tree.hidden=!ready;
    if(ready)tree.append(entryRow({name:root===Home?'Home':'Linux /',path:root,type:'d'}));
    updateActions();
    if(focusPath){
      const row=[...tree.querySelectorAll('.tree-row')].find(el=>el.dataset.path===focusPath);
      row?.focus({preventScroll:true});
    }
  }

  async function read(path,force=false) {
    if(!ready||!active||(!force&&directories.has(path)))return;
    const current=mount, loading={};
    directories.set(path,loading);
    render();
    try {
      const entries=await call('list-files',{path});
      if(mount===current&&directories.get(path)===loading)loading.entries=entries;
    } catch (error) {
      if(mount===current&&directories.get(path)===loading)loading.error=error.message;
    }
    if(mount===current&&directories.get(path)===loading)render();
  }

  function openRoot(path) {
    root=path;
    selected={path,type:'d'};
    expanded.add(path);
    get('tree-home').setAttribute('aria-pressed',String(path===Home));
    get('tree-root').setAttribute('aria-pressed',String(path==='/'));
    feedback();
    render();
    void read(path);
  }

  function select(entry,toggle) {
    selected=entry;
    if(toggle&&expanded.has(entry.path))expanded.delete(entry.path);
    else if(toggle){expanded.add(entry.path);void read(entry.path);}
    render(entry.path);
  }

  function setReady(next) {
    if(ready===next)return;
    mount++;
    ready=next;working=false;directories.clear();expanded.clear();
    openRoot(Home);
  }

  get('tree-home').onclick=()=>openRoot(Home);
  get('tree-root').onclick=()=>openRoot('/');
  refresh.onclick=()=>{
    const path=selected.type==='d'?selected.path:parentDir(selected.path);
    expanded.add(path);
    void read(path,true);
  };
  upload.onclick=()=>fileInput.click();
  async function uploadFiles(files) {
    if(upload.disabled||!files.length)return;
    const target=selected.path,current=mount;
    working=true;
    updateActions();
    try {
      for (const file of files) {
        feedback('Uploading '+file.name+'…');
        await call('upload-file',{path:target,file},120000);
        if(current!==mount)return;
      }
      expanded.add(target);
      feedback(files.length===1?'Uploaded '+files[0].name:'Uploaded '+files.length+' files');
    } catch (error) {
      if(current===mount)feedback(error.message,true);
    } finally {
      if(current===mount){
        working=false; updateActions();void read(target,true);
      }
    }
  }
  fileInput.onchange=()=>{
    const files=[...fileInput.files];
    fileInput.value='';
    void uploadFiles(files);
  };
  for(const type of ['dragover','drop'])panel.addEventListener(type,event=>{
    if(!event.dataTransfer?.types.includes('Files'))return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect=upload.disabled?'none':'copy';
    if(type==='drop')void uploadFiles([...event.dataTransfer.files]);
  });
  receive.onclick=async()=>{
    if(receive.disabled)return;
    const path=selected.path, current=mount;
    working=true;updateActions();feedback('Reading file…');
    try{
      const blob=await call('download-file',{path});
      if(current===mount){download(blob,path.split('/').at(-1));feedback();}
    }catch(error){if(current===mount)feedback(error.message,true);}
    finally{if(current===mount){working=false;updateActions();}}
  };
  tree.addEventListener('keydown',event=>{
    const row=event.target.closest('.tree-row');
    if(!row)return;
    const rows=[...tree.querySelectorAll('.tree-row')];
    const at=rows.indexOf(row);
    let next;
    if(event.key==='ArrowDown')next=rows[at+1];
    else if(event.key==='ArrowUp')next=rows[at-1];
    else if(event.key==='ArrowRight'&&row.hasAttribute('aria-expanded')){
      if(row.getAttribute('aria-expanded')==='false')row.click();
      else next=row.nextElementSibling?.querySelector('.tree-row');
    }else if(event.key==='ArrowLeft'){
      if(row.getAttribute('aria-expanded')==='true')row.click();
      else next=row.parentElement.parentElement.previousElementSibling;
    }else return;
    event.preventDefault();
    next?.focus();
  });

  openRoot(Home);
  return {
    setReady,
    setLocked(value){locked=value;updateActions();},
    setActive(value){active=value;if(active&&ready){render();void read(root);}}
  };
}
