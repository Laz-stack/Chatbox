package io.github.lazstack.chatbox;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.File;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A plain browser for card sites (Datacat first). Every Download on the page is caught here and
 * sent straight to Chatbox's import review, instead of landing in the phone's Downloads.
 *
 * Opened by Chatbox with chatbox://browse?url=https://… (an intent: link on the Datacat screen).
 */
public class BrowseActivity extends Activity {
    private static final String START = "https://datacat.run/characters/recent";

    // Runs at the start of every page. Download links made in the page (blob: and data:) are read
    // as they're clicked, before the page can throw them away, and handed to the app with the
    // file name the site gave them.
    private static final String HOOK =
            "(function(){if(window.__cbHook)return;window.__cbHook=1;" +
            "function send(h,n){fetch(h).then(function(r){return r.blob()}).then(function(b){" +
            "var f=new FileReader();f.onload=function(){ChatboxDownload.take(String(f.result),n||'')};" +
            "f.onerror=function(){ChatboxDownload.fail('read')};f.readAsDataURL(b)})" +
            ".catch(function(e){ChatboxDownload.fail(String(e))})}" +
            "function catchIt(a){var h=a&&a.href||'';if(!a||!a.hasAttribute||!a.hasAttribute('download'))return false;" +
            "if(h.indexOf('blob:')!==0&&h.indexOf('data:')!==0)return false;send(h,a.getAttribute('download'));return true}" +
            "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[download]');" +
            "if(catchIt(a)){e.preventDefault();e.stopImmediatePropagation()}},true);" +
            "var click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!catchIt(this))return click.apply(this,arguments)};" +
            "var rev=URL.revokeObjectURL;URL.revokeObjectURL=function(u){setTimeout(function(){rev.call(URL,u)},60000)};" +
            "})();";

    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private WebView web;
    private TextView title;
    private TextView host;
    private ProgressBar bar;
    private boolean busy;

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        int ink = getColor(R.color.ink), cream = getColor(R.color.cream), dim = getColor(R.color.dim);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ink);

        // Top bar: back, where you are, Done.
        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setPadding(dp(4), 0, dp(12), 0);
        TextView back = new TextView(this);
        back.setText("‹");
        back.setTextColor(cream);
        back.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        back.setGravity(Gravity.CENTER);
        back.setContentDescription("Back");
        back.setOnClickListener(v -> goBack());
        top.addView(back, new LinearLayout.LayoutParams(dp(48), dp(56)));

        LinearLayout where = new LinearLayout(this);
        where.setOrientation(LinearLayout.VERTICAL);
        title = new TextView(this);
        title.setTextColor(cream);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        title.setTypeface(Typeface.create("sans-serif-condensed", Typeface.BOLD));
        title.setSingleLine(true);
        title.setEllipsize(TextUtils.TruncateAt.END);
        title.setText("Card sites");
        host = new TextView(this);
        host.setTextColor(dim);
        host.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        host.setSingleLine(true);
        host.setEllipsize(TextUtils.TruncateAt.END);
        host.setText("Tap Download on a card to bring it to Chatbox");
        where.addView(title);
        where.addView(host);
        top.addView(where, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        TextView done = new TextView(this);
        done.setText("Done");
        done.setTextColor(ink);
        done.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        done.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        done.setGravity(Gravity.CENTER);
        done.setPadding(dp(16), 0, dp(16), 0);
        GradientDrawable plate = new GradientDrawable();
        plate.setColor(cream);
        plate.setCornerRadius(dp(4));
        done.setBackground(plate);
        done.setOnClickListener(v -> finish());
        LinearLayout.LayoutParams dl = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(36));
        dl.leftMargin = dp(8);
        top.addView(done, dl);
        root.addView(top, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56)));

        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(getColor(R.color.yellow)));
        bar.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(getColor(R.color.line)));
        bar.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(getColor(R.color.yellow)));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)));

        web = new WebView(this);
        web.setBackgroundColor(ink);
        FrameLayout holder = new FrameLayout(this);
        holder.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(holder, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);

        // Android 15 draws apps edge to edge: keep the bar below the status bar and the page above
        // the keyboard and the navigation bar.
        root.setOnApplyWindowInsetsListener((v, in) -> {
            int t, b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets s = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                t = s.top;
                b = s.bottom;
            } else {
                t = in.getSystemWindowInsetTop();
                b = in.getSystemWindowInsetBottom();
            }
            v.setPadding(0, t, 0, b);
            return in;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "ChatboxDownload");
        boolean early = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        if (early) WebViewCompat.addDocumentStartJavaScript(web, HOOK, Collections.singleton("*"));

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return leave(req.getUrl());
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                showWhere(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!early) view.evaluateJavascript(HOOK, null);
                showWhere(url);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int p) {
                if (busy) return;
                bar.setIndeterminate(false);
                bar.setProgress(p);
                bar.setVisibility(p >= 100 ? View.INVISIBLE : View.VISIBLE);
            }

            @Override
            public void onReceivedTitle(WebView view, String t) {
                if (t != null && !t.isEmpty() && !busy) title.setText(t);
            }
        });
        web.setDownloadListener((url, ua, disposition, type, length) -> {
            if (url.startsWith("blob:")) {
                // A page-made file the click hook didn't see: read it the same way.
                web.evaluateJavascript(HOOK + "(function(){var a=document.createElement('a');a.href=" + js(url)
                        + ";a.setAttribute('download'," + js(URLUtil.guessFileName(url, disposition, type)) + ");a.click()})()", null);
                return;
            }
            if (url.startsWith("data:")) {
                takeDataUrl(url, URLUtil.guessFileName(url, disposition, type));
                return;
            }
            fetchFile(url, ua, disposition, type);
        });

        if (state != null) web.restoreState(state);
        else web.loadUrl(startUrl(getIntent()));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        web.loadUrl(startUrl(intent));
    }

    /** chatbox://browse?url=https://… ; anything but an https page opens Datacat. */
    private static String startUrl(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        String u = data == null ? null : data.getQueryParameter("url");
        if (u != null && u.startsWith("https://")) return u;
        return START;
    }

    private void showWhere(String url) {
        if (busy) return;
        try {
            host.setText(Uri.parse(url).getHost());
        } catch (Exception ignored) {}
    }

    /** Links to anything but a web page open in their own app; Chatbox links close this. */
    private boolean leave(Uri u) {
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
        if (scheme.equals("https") || scheme.equals("http")) {
            if ("laz-stack.github.io".equalsIgnoreCase(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/Chatbox")) {
                finish();
                return true;
            }
            return false;
        }
        try {
            Intent i = scheme.equals("intent") ? Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) : new Intent(Intent.ACTION_VIEW, u);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            i.setComponent(null);
            i.setSelector(null);
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "No app here opens that link.", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private void goBack() {
        if (web.canGoBack()) web.goBack();
        else finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBack();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        work.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    // ---------------------------------------------------------------- downloads

    private void setBusy(boolean on, String what) {
        busy = on;
        bar.setVisibility(on ? View.VISIBLE : View.INVISIBLE);
        bar.setIndeterminate(on);
        if (on) {
            title.setText(what);
            host.setText("Chatbox opens the review next");
        } else {
            title.setText(web.getTitle());
            showWhere(web.getUrl() == null ? "" : web.getUrl());
        }
    }

    private void fetchFile(String url, String ua, String disposition, String type) {
        if (busy) return;
        setBusy(true, "Getting the card…");
        String referer = web.getUrl();
        work.execute(() -> {
            HttpURLConnection h = null;
            try {
                h = (HttpURLConnection) new URL(url).openConnection();
                h.setConnectTimeout(15000);
                h.setReadTimeout(30000);
                h.setInstanceFollowRedirects(true);
                if (ua != null) h.setRequestProperty("User-Agent", ua);
                if (referer != null) h.setRequestProperty("Referer", referer);
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) h.setRequestProperty("Cookie", cookies);
                int code = h.getResponseCode();
                if (code >= 400) throw new Exception("the site said " + code);
                String cd = h.getHeaderField("Content-Disposition");
                String name = URLUtil.guessFileName(h.getURL().toString(), cd != null ? cd : disposition, h.getContentType() != null ? h.getContentType() : type);
                byte[] data = CardHandoff.readAll(h.getInputStream(), CardHandoff.MAX_BYTES);
                hand(data, name);
            } catch (Exception e) {
                runOnUiThread(() -> fail("Couldn't download that: " + e.getMessage()));
            } finally {
                if (h != null) h.disconnect();
            }
        });
    }

    private void takeDataUrl(String dataUrl, String name) {
        if (busy) return;
        setBusy(true, "Getting the card…");
        work.execute(() -> {
            try {
                int comma = dataUrl.indexOf(',');
                if (comma < 0) throw new Exception("empty");
                String head = dataUrl.substring(0, comma);
                String body = dataUrl.substring(comma + 1);
                byte[] data = head.endsWith(";base64")
                        ? Base64.decode(body, Base64.DEFAULT)
                        : Uri.decode(body).getBytes(java.nio.charset.StandardCharsets.UTF_8);
                if (data.length > CardHandoff.MAX_BYTES) throw new Exception("too big");
                hand(data, name);
            } catch (Exception e) {
                runOnUiThread(() -> fail("Couldn't read that download."));
            }
        });
    }

    /** On the worker thread: keep the file if it's a card, then open Chatbox with it. */
    private void hand(byte[] data, String name) throws Exception {
        File f = CardHandoff.save(this, data, name);
        if (f == null) {
            runOnUiThread(() -> fail("That download isn't a character card (PNG, JSON, ZIP or CHARX)."));
            return;
        }
        runOnUiThread(() -> setBusy(true, "Sending " + f.getName() + " to Chatbox…"));
        CardHandoff.deliver(this, Collections.singletonList(f), message -> {
            setBusy(false, null);
            if (message == null) {
                finish();
                return;
            }
            Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        });
    }

    private void fail(String message) {
        setBusy(false, null);
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private static String js(String s) {
        return "'" + s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n").replace("\r", "") + "'";
    }

    /** What the page script calls with a download it read. */
    private class Bridge {
        @JavascriptInterface
        public void take(String dataUrl, String name) {
            runOnUiThread(() -> takeDataUrl(dataUrl, name == null || name.isEmpty() ? "card" : name));
        }

        @JavascriptInterface
        public void fail(String why) {
            runOnUiThread(() -> BrowseActivity.this.fail("Couldn't read that download."));
        }
    }
}
