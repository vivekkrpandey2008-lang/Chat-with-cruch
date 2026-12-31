// bilalgursen/liquid-glass 64e81488, unmodified GlassLayer mounted inside native controls.
import {createRoot} from 'react-dom/client'
import {GlassLayer} from './liquid-glass/glass-layer'
const selector = '#find,#settings-open,#add,#btn-send,#account button.solid,.profile-actions button,#publish button.solid,.entry button,.search button,main #request button,main #reset button,#signin .solid,#btn-enter,#btn-image,#share-code,#settings-close,#dismiss,#exit-people,#save-login,#get-code,#logout,#return-login,#back-create,#btn-theme,#more,#instagram,#appeal,#cancel-login,#bg-photo,#bg-reset'
const roots = new Map()
function refresh(){
  for(const [button,{root,host}] of roots){
    if(button.disabled || !host.isConnected || !button.getClientRects().length){
      roots.delete(button)
      root.unmount()
      host.remove()
    }
  }
  for(const button of document.querySelectorAll(selector)){
    if(roots.has(button)||button.disabled||!button.getClientRects().length)continue
    const host=document.createElement('span')
    host.dataset.glassHost=''
    host.setAttribute('aria-hidden','true')
    button.prepend(host)
    const root=createRoot(host)
    roots.set(button,{root,host})
    const clear=button.matches('#find,#settings-open,#add,.profile-actions button,#btn-image,#share-code,#settings-close,#dismiss,#exit-people,#btn-theme')
    root.render(<GlassLayer material={clear?'clear':'tinted'} trigger="button" backdrop=".section-head,.profile-actions,.chat-input-row,.chat-topbar,header,.theme-picker,.brand,dialog" except="input,textarea,.msg,[contenteditable]" optics={{reflection:.28,shadow:.55,inner:.45}} />)
  }
}
let pending=false
new MutationObserver(records=>{
  if(pending||records.every(r=>r.target.closest?.('[data-glass-host]')))return
  pending=true
  requestAnimationFrame(()=>{pending=false;refresh()})
}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class','open','disabled']})
refresh()
