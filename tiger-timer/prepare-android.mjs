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
import android.content.Intent;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;
import java.util.concurrent.ConcurrentLinkedQueue;

public class MainActivity extends BridgeActivity {
  private TextToSpeech tigerTts;
  private volatile boolean ttsReady = false;
  private final ConcurrentLinkedQueue<String> pending = new ConcurrentLinkedQueue<>();
  private final Object ttsLock = new Object();

  @Override public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    getBridge().getWebView().addJavascriptInterface(new TtsBridge(), "TigerNativeTTS");
    tigerTts = new TextToSpeech(this, status -> {
      if (status == TextToSpeech.SUCCESS) {
        int result = tigerTts.setLanguage(new Locale("fa", "IR"));
        if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
          result = tigerTts.setLanguage(new Locale("fa"));
        }
        ttsReady = result >= TextToSpeech.LANG_AVAILABLE;
        if (ttsReady) drainQueue();
        notifyWebReady();
      } else {
        ttsReady = false;
        notifyWebReady();
      }
    });
  }

  private void notifyWebReady() {
    runOnUiThread(() -> {
      if (getBridge() != null && getBridge().getWebView() != null) {
        getBridge().getWebView().evaluateJavascript(
          "window.dispatchEvent(new CustomEvent('tiger-tts-ready',{detail:{ready:" + ttsReady + "}}))", null);
      }
    });
  }

  private void drainQueue() {
    String text;
    while (ttsReady && (text = pending.poll()) != null) speakNow(text);
  }

  private void speakNow(String text) {
    if (tigerTts == null || text == null || text.trim().isEmpty()) return;
    tigerTts.setSpeechRate(0.9f);
    tigerTts.speak(text, TextToSpeech.QUEUE_ADD, null, "tiger-" + System.nanoTime());
  }

  private class TtsBridge {
    @JavascriptInterface public boolean isReady() { return ttsReady; }
    @JavascriptInterface public void speak(String text) {
      if (text == null) return;
      runOnUiThread(() -> {
        if (ttsReady) speakNow(text);
        else pending.offer(text);
      });
    }
    @JavascriptInterface public void installVoiceData() {
      runOnUiThread(() -> {
        try {
          Intent intent = new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA);
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          startActivity(intent);
        } catch (Exception e) {
          try {
            Intent settings = new Intent("com.android.settings.TTS_SETTINGS");
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(settings);
          } catch (Exception ignored) {}
        }
      });
    }
  }

  @Override public void onDestroy() {
    if (tigerTts != null) { tigerTts.stop(); tigerTts.shutdown(); }
    super.onDestroy();
  }
}`;

await fs.writeFile(path.join(javaDir,'MainActivity.java'),java);
console.log('TIGER TIMER launcher icons and native Android Persian TTS bridge prepared.');
