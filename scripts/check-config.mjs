// EAS invokes this after dependency installation. Development/preview builds may use guest mode.
if(process.env.EAS_BUILD_PROFILE==='production'){
  const required=['APP_IOS_BUNDLE_ID','APP_ANDROID_PACKAGE','EXPO_PUBLIC_EAS_PROJECT_ID',
    'EXPO_PUBLIC_SUPABASE_URL','EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'EXPO_PUBLIC_REVENUECAT_IOS_KEY','EXPO_PUBLIC_REVENUECAT_ANDROID_KEY',
    'EXPO_PUBLIC_PRIVACY_URL','EXPO_PUBLIC_TERMS_URL','EXPO_PUBLIC_SUPPORT_EMAIL'];
  const missing=required.filter(k=>!process.env[k]);
  if(missing.length)throw new Error(`Production setup incomplete: ${missing.join(', ')}. Use the preview profile for guest-only tests.`);
  for(const k of ['EXPO_PUBLIC_SUPABASE_URL','EXPO_PUBLIC_PRIVACY_URL','EXPO_PUBLIC_TERMS_URL']){
    const u=new URL(process.env[k]);if(u.protocol!=='https:'||u.hostname.endsWith('example.com'))throw new Error(`${k} needs a real HTTPS URL.`);
  }
  for(const k of ['APP_IOS_BUNDLE_ID','APP_ANDROID_PACKAGE'])if(process.env[k].startsWith('com.example.')||process.env[k].startsWith('com.yourcompany.'))throw new Error(`Choose your own ${k}.`);
  console.log('Required production configuration is present. Store setup and device testing are still required.');
}else console.log('Development/preview: account and store services may be unconfigured.');
