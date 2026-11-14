const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {webcrypto} = require("node:crypto");

const calls = [];
const stored = new Map();
let googleEnabled = true;
let googleButtonOptions = null;
let googleRendered = false;
const client = {
  auth: {
    onAuthStateChange: () => {},
    getSession: async () => ({data:{session:null},error:null}),
    signUp: async values => {calls.push(["signUp",values]);return {data:{session:null},error:null};},
    signInWithPassword: async values => {calls.push(["password",values]);return {error:null};},
    signInWithOtp: async values => {calls.push(["link",values]);return {error:null};},
    signInWithOAuth: async values => {calls.push(["google",values]);return {error:null};},
    signInWithIdToken: async values => {calls.push(["google-token",values]);return {error:null};}
  }
};
const context = {
  window:{SOARTRACE_SUPABASE_CONFIG:{url:"https://example.supabase.co",key:"sb_publishable_test",googleClientId:"test-id.apps.googleusercontent.com"},supabase:{createClient:()=>client},location:{origin:"https://soartrace-iphone-web.expo.app",pathname:"/"},google:{accounts:{id:{initialize:values=>googleButtonOptions=values,renderButton:()=>googleRendered=true}}}},
  document:{getElementById:()=>({textContent:""})},
  sessionStorage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},
  fetch:async () => ({ok:true,json:async () => ({external:{google:googleEnabled}})}),
  setTimeout,console,Date,crypto:webcrypto,TextEncoder,btoa,Uint8Array
};
vm.runInNewContext(fs.readFileSync(require.resolve("../dist/account.js"),"utf8")+"\nthis.testAccount=account;",context);
const account=context.testAccount;
(async () => {
  await account.init(() => {});
  assert.equal(account.state.googleEnabled,true);
  for(let attempt=0;attempt<100&&!account.state.googleButtonReady;attempt++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(account.state.googleButtonReady,true);
  assert.equal(googleRendered,true);
  assert.equal(googleButtonOptions.client_id,"test-id.apps.googleusercontent.com");
  googleButtonOptions.callback({credential:"example-google-id-token"});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(calls[0][0],"google-token");
  assert.equal(calls[0][1].nonce.length>20,true);
  assert.equal(calls[0][1].token,"example-google-id-token");
  await account.signInWithGoogle();
  assert.equal(calls[1][1].provider,"google");
  assert.equal(calls[1][1].options.redirectTo,"https://soartrace-iphone-web.expo.app/");
  await account.register({email:"member@example.com",full_name:"Club Member",country:"Japan",phone:"",password:"test-pass-123"});
  assert.equal(calls[2][0],"signUp");
  assert.equal(calls[2][1].options.emailRedirectTo,"https://soartrace-iphone-web.expo.app/");
  assert.equal(calls[2][1].options.data.country,"Japan");
  assert.equal(stored.has("soartrace-pending-profile"),true);
  await account.signIn("member@example.com","test-pass-123");
  assert.equal(calls[3][0],"password");
  await account.sendLink("member@example.com");
  assert.equal(calls[4][1].options.shouldCreateUser,false);
  account.state.user={id:"test-user",email:"member@example.com"};
  client.from=table=>({upsert:async values=>{calls.push([table,values]);return {error:null};}});
  await account.saveProfile({first_name:"Ada",middle_name:"Byron",last_name:"Lovelace",country:"United Kingdom",phone:""},false);
  assert.equal(calls[5][0],"member_profiles");
  assert.equal(calls[5][1].full_name,"Ada Byron Lovelace");
  assert.equal(calls[5][1].phone,null);
  googleEnabled=false;
  await account.checkGoogleAvailability();
  await assert.rejects(()=>account.signInWithGoogle(),/still being configured/);
  console.log("Account and Google sign-in checks passed");
})().catch(error=>{console.error(error);process.exitCode=1;});
