package io.github.arjcodex.arjogallery;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JsResult;
import android.app.AlertDialog;
import android.content.ContentValues;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private OnBackInvokedCallback backCb;
    private ArjBridge bridge;
    private File captureFile;

    private void closeFileCb(Uri[] value) {
        if (fileCb != null) {
            ValueCallback<Uri[]> cb = fileCb;
            fileCb = null;
            cb.onReceiveValue(value);
        }
    }

    // Back law (2026-12-17): the web layer decides. Internal Back is
    // immediate unless unsaved data/a running operation would be lost;
    // root Back asks Stay/Exit in-app and only then calls ArjNative.exitApp.
    public class ArjBridge {
        @JavascriptInterface public void exitApp() {
            runOnUiThread(new Runnable() {
                @Override public void run() { finish(); }
            });
        }

        // Launcher disguise: activity-alias components carry another A.R.J
        // app's icon AND label. Exactly one alias is enabled at a time.
        private final String[][] DISGUISES = {
            {"gallery", "LauncherGallery"},
            {"calculator", "LauncherCalculator"},
            {"notes", "LauncherNotes"},
            {"tasks", "LauncherTasks"},
            {"music", "LauncherMusic"},
            {"health", "LauncherHealth"},
        };

        private ComponentName aliasComponent(String alias) {
            return new ComponentName(getPackageName(), getPackageName() + "." + alias);
        }

        @JavascriptInterface public String getLauncherDisguise() {
            PackageManager pm = getPackageManager();
            for (String[] disguise : DISGUISES) {
                int state = pm.getComponentEnabledSetting(aliasComponent(disguise[1]));
                if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                    return disguise[0];
                }
            }
            return "gallery";
        }

        @JavascriptInterface public boolean setLauncherDisguise(String key) {
            String target = null;
            for (String[] disguise : DISGUISES) {
                if (disguise[0].equals(key)) target = disguise[1];
            }
            if (target == null) return false;
            try {
                PackageManager pm = getPackageManager();
                // Enable the new alias first so the app never has zero
                // launcher entries, then disable the rest. DONT_KILL_APP
                // keeps the running gallery (and unlocked vault) alive.
                pm.setComponentEnabledSetting(aliasComponent(target),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP);
                for (String[] disguise : DISGUISES) {
                    if (!disguise[1].equals(target)) {
                        pm.setComponentEnabledSetting(aliasComponent(disguise[1]),
                            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                            PackageManager.DONT_KILL_APP);
                    }
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }
        private File saveTmp; private OutputStream saveOut; private String saveName; private String saveMime;
        private File shareTmp; private OutputStream shareOut; private String shareName; private String shareMime;
        private String safeName(String n){ String x=n==null?"file":n.replaceAll("[^A-Za-z0-9._ -]","_"); return x.isEmpty()||x.equals(".")||x.equals("..")?"file":x; }
        private void closeQuietly(OutputStream out){ try{ if(out!=null) out.close(); }catch(Exception e){} }
        private void deleteQuietly(File f){ try{ if(f!=null) f.delete(); }catch(Exception e){} }
        // Decrypted share copies must not accumulate in cacheDir forever
        // (Qwen V4): prune on launch and before each new share.
        private void pruneShared(long maxAgeMs){
            try{
                File dir=new File(getCacheDir(),"shared");
                File[] files=dir.listFiles();
                if(files==null) return;
                long cutoff=System.currentTimeMillis()-maxAgeMs;
                for(File f:files){ if(f.isFile() && f.lastModified()<cutoff) f.delete(); }
            }catch(Exception e){}
        }
        @JavascriptInterface public boolean saveStart(String name,String mime){
            if(saveOut!=null) return false; // one native save at a time
            try{ saveName=safeName(name); saveMime=mime==null?"application/octet-stream":mime;
                saveTmp=File.createTempFile("export",".tmp",getCacheDir()); saveOut=new FileOutputStream(saveTmp); return true;
            }catch(Exception e){ closeQuietly(saveOut); saveOut=null; deleteQuietly(saveTmp); saveTmp=null; return false; } }
        @JavascriptInterface public boolean saveChunk(String b64){
            try{ if(saveOut==null||b64==null||b64.length()>1048576) return false; saveOut.write(Base64.decode(b64,Base64.DEFAULT)); return true; }
            catch(Exception e){ return false; } }
        @JavascriptInterface public boolean saveFinish(){
            Uri pendingUri=null;
            try{ if(saveOut==null||saveTmp==null) return false; saveOut.close(); saveOut=null;
                boolean ok;
                if(Build.VERSION.SDK_INT>=29){
                    ContentValues v=new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME,saveName);
                    v.put(MediaStore.MediaColumns.MIME_TYPE,saveMime);
                    Uri coll=saveMime.startsWith("image/")?MediaStore.Images.Media.EXTERNAL_CONTENT_URI:MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH,saveMime.startsWith("image/")?Environment.DIRECTORY_PICTURES+"/ARJO Gallery":Environment.DIRECTORY_DOWNLOADS);
                    v.put(MediaStore.MediaColumns.IS_PENDING,1);
                    pendingUri=getContentResolver().insert(coll,v); if(pendingUri==null) return false;
                    OutputStream out=getContentResolver().openOutputStream(pendingUri);
                    if(out==null) throw new java.io.IOException("no output stream");
                    FileInputStream in=new FileInputStream(saveTmp); byte[] buf=new byte[65536]; int n;
                    try{ while((n=in.read(buf))>0) out.write(buf,0,n); } finally { in.close(); out.close(); }
                    v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING,0);
                    ok=getContentResolver().update(pendingUri,v,null,null)>0;
                    if(ok) pendingUri=null; else { try{ getContentResolver().delete(pendingUri,null,null); }catch(Exception ignored){} pendingUri=null; }
                } else {
                    // API 24-28: app-specific Downloads (no broad storage
                    // permission). The UI says "saved on this device", never
                    // claims public Downloads/Pictures here (Qwen V5).
                    File dir=getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS); if(dir==null) dir=getFilesDir();
                    File dest=new File(dir,saveName);
                    File tmpDest=File.createTempFile("save",".part",dir);
                    FileInputStream in=new FileInputStream(saveTmp);
                    FileOutputStream out=new FileOutputStream(tmpDest); byte[] buf=new byte[65536]; int n;
                    try{ while((n=in.read(buf))>0) out.write(buf,0,n); out.getFD().sync(); }
                    finally { in.close(); out.close(); }
                    if(tmpDest.length()!=saveTmp.length()){ deleteQuietly(tmpDest); ok=false; }
                    else {
                        // Replace only after the copy is complete and verified:
                        // a failed save never truncates the previous good file.
                        if(dest.exists()){
                            // Never delete the previous good file: save beside it.
                            String base=saveName; int dot=base.lastIndexOf('.');
                            String unique=(dot>0?base.substring(0,dot):base)+"-"+System.currentTimeMillis()+(dot>0?base.substring(dot):"");
                            dest=new File(dir,unique);
                        }
                        {
                            ok=tmpDest.renameTo(dest);
                            if(ok) android.media.MediaScannerConnection.scanFile(MainActivity.this,new String[]{dest.getAbsolutePath()},new String[]{saveMime},null);
                            else deleteQuietly(tmpDest);
                        }
                    }
                }
                return ok;
            }catch(Exception e){
                if(pendingUri!=null){ try{ getContentResolver().delete(pendingUri,null,null); }catch(Exception ignored){} }
                return false;
            } finally {
                closeQuietly(saveOut); saveOut=null; deleteQuietly(saveTmp); saveTmp=null;
            } }
        @JavascriptInterface public void saveAbort(){ closeQuietly(saveOut); saveOut=null; deleteQuietly(saveTmp); saveTmp=null; }
        @JavascriptInterface public boolean shareStart(String name,String mime){
            if(shareOut!=null) return false;
            try{ pruneShared(10*60*1000L);
                shareName=safeName(name); shareMime=mime==null?"*/*":mime;
                shareTmp=File.createTempFile("share",".tmp",getCacheDir()); shareOut=new FileOutputStream(shareTmp); return true;
            }catch(Exception e){ closeQuietly(shareOut); shareOut=null; deleteQuietly(shareTmp); shareTmp=null; return false; } }
        @JavascriptInterface public boolean shareChunk(String b64){
            try{ if(shareOut==null||b64==null||b64.length()>1048576) return false; shareOut.write(Base64.decode(b64,Base64.DEFAULT)); return true; }
            catch(Exception e){ return false; } }
        @JavascriptInterface public boolean shareFinish(){
            try{ if(shareOut==null||shareTmp==null) return false; shareOut.close(); shareOut=null;
                File dir=new File(getCacheDir(),"shared"); dir.mkdirs();
                // Unique name per share: a second share never overwrites a
                // file the previous receiver may still be reading.
                String fn=System.currentTimeMillis()+"-"+shareName;
                File dest=new File(dir,fn);
                if(!shareTmp.renameTo(dest)){
                    FileInputStream in=new FileInputStream(shareTmp); OutputStream out=new FileOutputStream(dest);
                    byte[] buf=new byte[65536]; int n;
                    try{ while((n=in.read(buf))>0) out.write(buf,0,n); } finally { in.close(); out.close(); }
                    deleteQuietly(shareTmp);
                }
                shareTmp=null;
                Uri uri=Uri.parse("content://io.github.arjcodex.arjogallery.share/"+Uri.encode(fn));
                Intent i=new Intent(Intent.ACTION_SEND); i.setType(shareMime);
                i.putExtra(Intent.EXTRA_STREAM,uri); i.setClipData(android.content.ClipData.newRawUri("",uri)); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                final CountDownLatch latch=new CountDownLatch(1); final AtomicBoolean started=new AtomicBoolean(false);
                runOnUiThread(new Runnable(){public void run(){ try{ startActivity(Intent.createChooser(i,"Share photo")); started.set(true); }catch(Exception ignored){} finally{ latch.countDown(); } }});
                return latch.await(5,TimeUnit.SECONDS) && started.get();
            }catch(Exception e){ closeQuietly(shareOut); shareOut=null; deleteQuietly(shareTmp); shareTmp=null; return false; } }
        @JavascriptInterface public void shareAbort(){ closeQuietly(shareOut); shareOut=null; deleteQuietly(shareTmp); shareTmp=null; }
        @JavascriptInterface public void clearShared(){ pruneShared(10*60*1000L); } // never delete an in-flight share (B1)
        void pruneCaptures(){
            try{ File dir=new File(getCacheDir(),"shared"); File[] files=dir.listFiles();
                if(files!=null) for(File f:files){ if(f.isFile() && f.getName().endsWith("-camera.jpg")) f.delete(); }
            }catch(Exception e){}
        }

    }

    private void handleBack() {
        if (web == null) { finish(); return; }
        web.evaluateJavascript(
            "(function(){try{return window.__arjBack&&window.__arjBack()?'handled':'unhandled'}"
            + "catch(e){return 'unhandled'}})()",
            new ValueCallback<String>() {
                @Override public void onReceiveValue(String value) {
                    if (value != null && value.equals("\"handled\"")) return;
                    if (web != null && web.canGoBack()) web.goBack();
                    else finish();
                }
            });
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 11, 15));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setGeolocationEnabled(false);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
        bridge = new ArjBridge();
        bridge.pruneShared(10*60*1000L); // keep a pending share across process recreation
        bridge.pruneCaptures();
        web.addJavascriptInterface(bridge, "ArjNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (u.startsWith("file:///android_asset/")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))); }
                catch (Exception e) { /* no handler; stay in app */ }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView v,String url,String msg,final JsResult r){
                new AlertDialog.Builder(MainActivity.this).setMessage(msg)
                    .setPositiveButton("Confirm",new android.content.DialogInterface.OnClickListener(){public void onClick(android.content.DialogInterface d,int w){r.confirm();}})
                    .setNegativeButton("Cancel",new android.content.DialogInterface.OnClickListener(){public void onClick(android.content.DialogInterface d,int w){r.cancel();}})
                    .setOnCancelListener(new android.content.DialogInterface.OnCancelListener(){public void onCancel(android.content.DialogInterface d){r.cancel();}}).show(); return true; }
            @Override public boolean onJsAlert(WebView v,String url,String msg,final JsResult r){
                new AlertDialog.Builder(MainActivity.this).setMessage(msg)
                    .setPositiveButton("OK",new android.content.DialogInterface.OnClickListener(){public void onClick(android.content.DialogInterface d,int w){r.confirm();}})
                    .setOnCancelListener(new android.content.DialogInterface.OnCancelListener(){public void onCancel(android.content.DialogInterface d){r.confirm();}}).show(); return true; }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                                                       FileChooserParams p) {
                closeFileCb(null);
                fileCb = cb;
                try {
                    if (p.isCaptureEnabled()) {
                        bridge.pruneCaptures();
                        File dir = new File(getCacheDir(), "shared"); dir.mkdirs();
                        captureFile = new File(dir, System.currentTimeMillis() + "-camera.jpg");
                        Uri out = Uri.parse("content://io.github.arjcodex.arjogallery.share/" + captureFile.getName());
                        Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        cam.putExtra(MediaStore.EXTRA_OUTPUT, out);
                        cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivityForResult(cam, 43);
                    } else startActivityForResult(p.createIntent(), 42);
                } catch (Exception e) {
                    closeFileCb(null);
                    return false;
                }
                return true;
            }
        });
        setContentView(web);
        // Android 13+ predictive back (required behaviour on Android 15 /
        // targetSdk 35, where onKeyDown/onBackPressed are no longer called).
        if (Build.VERSION.SDK_INT >= 33) {
            backCb = new OnBackInvokedCallback() {
                @Override public void onBackInvoked() { handleBack(); }
            };
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCb);
        }
        WebBackForwardList restored = (b != null) ? web.restoreState(b) : null;
        if (restored == null || web.getUrl() == null) {
            web.loadUrl("file:///android_asset/index.html");
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == 42) {
            closeFileCb(WebChromeClient.FileChooserParams.parseResult(res, data));
        } else if (req == 43) {
            Uri[] result = null;
            if (res == RESULT_OK && captureFile != null && captureFile.isFile() && captureFile.length() > 0) {
                result = new Uri[]{ Uri.parse("content://io.github.arjcodex.arjogallery.share/" + captureFile.getName()) };
            }
            captureFile = null;
            closeFileCb(result);
        }
    }

    @Override public boolean onKeyDown(int code, KeyEvent e) {
        if (code == KeyEvent.KEYCODE_BACK && Build.VERSION.SDK_INT < 33) {
            handleBack();
            return true;
        }
        return super.onKeyDown(code, e);
    }

    @Override protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        if (web != null) web.saveState(b);
    }

    @Override protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override protected void onDestroy() {
        closeFileCb(null);
        if (backCb != null && Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCb);
            backCb = null;
        }
        if (web != null) {
            ViewGroup parent = (ViewGroup) web.getParent();
            if (parent != null) parent.removeView(web);
            web.stopLoading();
            web.setWebChromeClient(null);
            web.setWebViewClient(null);
            web.clearHistory();
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
