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
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private OnBackInvokedCallback backCb;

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
    }

    private void handleBack() {
        if (web == null) { finish(); return; }
        web.evaluateJavascript(
            "(function(){try{return window.__arjBack&&window.__arjBack()?'handled':'unhandled'}"
            + "catch(e){return 'unhandled'}})()",
            new ValueCallback<String>() {
                @Override public void onReceiveValue(String value) {
                    if (value != null && value.contains("handled")) return;
                    if (web != null && web.canGoBack()) web.goBack();
                    else finish();
                }
            });
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 11, 15));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new ArjBridge(), "ArjNative");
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
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                                                       FileChooserParams p) {
                closeFileCb(null);
                fileCb = cb;
                try {
                    startActivityForResult(p.createIntent(), 42);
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
