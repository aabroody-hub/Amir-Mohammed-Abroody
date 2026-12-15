import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
const res=join(process.cwd(),"android/app/src/main/res");
const files={
 "values/ic_launcher_background.xml":`<resources><color name="ic_launcher_background">#07111B</color></resources>`,
 "drawable/ic_launcher_foreground.xml":`<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
 <path android:fillColor="#D8B477" android:pathData="M29,40 C30,23 41,14 54,14 C67,14 78,23 79,40 L74,45 L34,45 Z"/>
 <path android:fillColor="#D8B477" android:pathData="M36,43 L72,43 L69,61 C66,71 60,76 54,76 C48,76 42,71 39,61 Z"/>
 <path android:fillColor="#D8B477" android:pathData="M40,72 L20,82 L14,99 L94,99 L88,82 L68,72 L54,80 Z"/>
 <path android:fillColor="#D8B477" android:pathData="M38,80 L31,99 L45,99 L50,82 Z M59,82 L64,99 L78,99 L70,80 Z"/>
 <path android:fillColor="#D8B477" android:pathData="M61,57 L84,43 L88,49 L65,64 Z"/>
 <path android:fillColor="#D8B477" android:pathData="M81,43 L98,36 L101,42 L84,50 Z"/>
 <path android:fillColor="#D8B477" android:pathData="M94,37 L97,27 L101,28 L100,40 Z"/>
 <path android:fillColor="#07111B" android:pathData="M34,39 L74,39 L74,42 L34,42 Z"/>
 </vector>`,
 "mipmap-anydpi-v26/ic_launcher.xml":`<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground android:drawable="@drawable/ic_launcher_foreground"/></adaptive-icon>`,
 "mipmap-anydpi-v26/ic_launcher_round.xml":`<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground android:drawable="@drawable/ic_launcher_foreground"/></adaptive-icon>`
};
for(const [relative,content] of Object.entries(files)){const target=join(res,relative);mkdirSync(join(target,".."),{recursive:true});writeFileSync(target,content);}
console.log("WORLD WAR adaptive soldier icon configured.");
