const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const calls = [];
const stored = new Map();
const client = {
  auth: {
    onAuthStateChange: () => {},
    getSession: async () => ({data:{session:null},error:null}),
    signUp: async values => {calls.push(["signUp",values]);return {data:{session:null},error:null};},
    signInWithPassword: async values => {calls.push(["password",values]);return {error:null};},
    signInWithOtp: async values => {calls.push(["link",values]);return {error:null};}
  }
};
const context = {
  window:{SOARTRACE_SUPABASE_CONFIG:{url:"https://example.supabase.co",key:"sb_publishable_test"},supabase:{createClient:()=>client},location:{origin:"https://soartrace-iphone-web.expo.app",pathname:"/"}},
  sessionStorage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},
  setTimeout,console,Date
};
vm.runInNewContext(fs.readFileSync(require.resolve("../dist/account.js"),"utf8")+"\nthis.testAccount=account;",context);
const account=context.testAccount;
(async () => {
  await account.init(() => {});
  await account.register({email:"member@example.com",full_name:"Club Member",country:"Japan",phone:"",password:"test-pass-123"});
  assert.equal(calls[0][0],"signUp");
  assert.equal(calls[0][1].options.emailRedirectTo,"https://soartrace-iphone-web.expo.app/");
  assert.equal(calls[0][1].options.data.country,"Japan");
  assert.equal(stored.has("soartrace-pending-profile"),true);
  await account.signIn("member@example.com","test-pass-123");
  assert.equal(calls[1][0],"password");
  await account.sendLink("member@example.com");
  assert.equal(calls[2][1].options.shouldCreateUser,false);
  console.log("Account registration and sign-in checks passed");
})().catch(error=>{console.error(error);process.exitCode=1;});
