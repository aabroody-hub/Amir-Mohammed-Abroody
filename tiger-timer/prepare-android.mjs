import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root=process.cwd();
const jpg=Buffer.from((await fs.readFile(path.join(root,'assets/launcher.jpg.b64'),'utf8')).trim(),'base64');
const iconPath=path.join(root,'www/icon.png');
await fs.writeFile(iconPath,await sharp(jpg).resize(512,512,{fit:'cover'}).png().toBuffer());

const res=path.join(root,'android/app/src/main/res');
const sizes={mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192};
for(const [density,size] of Object.entries(sizes)){
 const dir=path.join(res,'mipmap-'+density); await fs.mkdir(dir,{recursive:true});
 const png=await sharp(jpg).resize(size,size,{fit:'cover'}).png().toBuffer();
 await fs.writeFile(path.join(dir,'ic_launcher.png'),png);
 await fs.writeFile(path.join(dir,'ic_launcher_round.png'),png);
 await fs.writeFile(path.join(dir,'ic_launcher_foreground.png'),png);
}
const adaptiveDir=path.join(res,'mipmap-anydpi-v26'); await fs.mkdir(adaptiveDir,{recursive:true});
const adaptive='<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground android:drawable="@mipmap/ic_launcher_foreground"/></adaptive-icon>';
await fs.writeFile(path.join(adaptiveDir,'ic_launcher.xml'),adaptive);
await fs.writeFile(path.join(adaptiveDir,'ic_launcher_round.xml'),adaptive);
const values=path.join(res,'values'); await fs.mkdir(values,{recursive:true});
await fs.writeFile(path.join(values,'ic_launcher_background.xml'),'<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_background">#080D18</color></resources>');
const javaDir=path.join(root,'android/app/src/main/java/com/abroody/tigertimer'); await fs.mkdir(javaDir,{recursive:true});
const java=`package com.abroody.tigertimer;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
  private TextToSpeech tigerTts;
  private boolean ttsReady = false;
  private String pendingText = null;
  @Override public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    tigerTts = new TextToSpeech(this, status -> {
      if (status == TextToSpeech.SUCCESS) {
        int result = tigerTts.setLanguage(Locale.forLanguageTag("fa-IR"));
        ttsReady = result != TextToSpeech.LANG_MISSING_DATA && result != TextToSpeech.LANG_NOT_SUPPORTED;
        if (pendingText != null) speakNow(pendingText);
      }
    });
    getBridge().getWebView().addJavascriptInterface(new Object() {
      @JavascriptInterface public void speak(String text) {
        runOnUiThread(() -> { pendingText = text; if (ttsReady) speakNow(text); });
      }
      @JavascriptInterface public boolean isReady() { return ttsReady; }
    }, "TigerNativeTTS");
  }
  private void speakNow(String text) {
    if (tigerTts == null || text == null) return;
    tigerTts.setSpeechRate(0.9f);
    tigerTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "tiger-" + System.currentTimeMillis());
    pendingText = null;
  }
  @Override protected void onDestroy() {
    if (tigerTts != null) { tigerTts.stop(); tigerTts.shutdown(); }
    super.onDestroy();
  }
}`;
await fs.writeFile(path.join(javaDir,'MainActivity.java'),java);
console.log('TIGER TIMER launcher icons and native Android Persian TTS bridge prepared.');
