const byId=id=>document.getElementById(id);
function showCode(){
  byId('start').hidden=true;
  byId('verify').hidden=false;
  byId('error').textContent='';
}
byId('already').onclick=showCode;
function submit(id,path,data,success){
  const form=byId(id);
  form.onsubmit=async event=>{
    event.preventDefault();
    const button=form.querySelector('button');
    button.disabled=true;
    byId('error').textContent='';
    try{
      const response=await fetch('/api/recovery'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data())});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(result.error||'Please try again.');
      success(result);
    }catch(error){byId('error').textContent=error.message}
    finally{button.disabled=false}
  };
}
submit('request','',()=>({identifier:byId('identifier').value}),result=>{
  byId('ref').textContent=result.ref;
  byId('ticket').hidden=false;
  showCode();
});
submit('reset','/reset',()=>{
  if(byId('newpass').value!==byId('confirm').value)throw Error('Passwords do not match.');
  return {code:byId('code').value,username:byId('username').value,password:byId('newpass').value};
},result=>{
  byId('reset').reset();
  byId('verify').hidden=true;
  byId('done').hidden=false;
  byId('user').textContent=result.username;
});
