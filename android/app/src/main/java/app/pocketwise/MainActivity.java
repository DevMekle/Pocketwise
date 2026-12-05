package app.pocketwise;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.provider.Telephony;
import android.text.TextUtils;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends Activity {
    static final String HOME = "https://pocketwise-beta.vercel.app/";
    static final String HOST = "pocketwise-beta.vercel.app";
    private static final int REQ_SMS = 1;
    private static final int REQ_NOTIFY = 2;
    private static final String CHANNEL = "captures";

    private static volatile MainActivity visible;
    private WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#f6f5f1"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setUserAgentString(s.getUserAgentString() + " PocketwiseApp/" + versionName());

        web.addJavascriptInterface(new Bridge(), "PocketwiseNative");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                if (scheme.equals("http") || scheme.equals("https")) {
                    String host = u.getHost() == null ? "" : u.getHost();
                    boolean ours = host.equals(HOST) || host.endsWith("razorpay.com");
                    if (ours || !req.isForMainFrame()) return false;
                    openExternal(new Intent(Intent.ACTION_VIEW, u));
                    return true;
                }
                try {
                    Intent it = scheme.equals("intent") ? Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) : new Intent(Intent.ACTION_VIEW, u);
                    openExternal(it);
                } catch (Exception ignored) {
                }
                return true; // upi://, tel:, intent:// and other app links open outside the WebView
            }
        });

        createChannel();
        handleShare(getIntent());
        if (saved == null) web.loadUrl(HOME); else web.restoreState(saved);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleShare(intent);
        js("window.onNativeCapture&&window.onNativeCapture()");
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = this;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(1);
        js("window.onNativeResume&&window.onNativeResume()");
    }

    @Override
    protected void onPause() {
        visible = null;
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code == REQ_SMS) {
            boolean ok = hasSms();
            js("window.onNativePermission&&window.onNativePermission('sms'," + ok + ")");
        }
    }

    private void handleShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (!TextUtils.isEmpty(text)) Store.add(this, "share", text, System.currentTimeMillis(), "share");
        intent.setAction(Intent.ACTION_MAIN);
    }

    private void js(String code) {
        if (web == null) return;
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    private void openExternal(Intent it) {
        try {
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(it);
        } catch (ActivityNotFoundException ignored) {
        }
    }

    private boolean hasSms() {
        return checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    private String versionName() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            return pi.versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    private void createChannel() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "New payments", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("A nudge to tag a payment Pocketwise just picked up");
        nm.createNotificationChannel(ch);
    }

    /** Called from the listener or SMS receiver after a payment is stored. */
    static void onCaptured(Context c) {
        MainActivity a = visible;
        if (a != null) {
            a.js("window.onNativeCapture&&window.onNativeCapture()");
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n = new Notification.Builder(c, CHANNEL)
                    .setSmallIcon(R.drawable.ic_stat)
                    .setColor(Color.parseColor("#0f6e56"))
                    .setContentTitle("New payment picked up")
                    .setContentText("Tap to see it and tag it in one tap.")
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .build();
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(1, n);
        } catch (Exception ignored) {
        }
    }

    /** Methods the web app can call. All data stays on the phone. */
    final class Bridge {
        @JavascriptInterface
        public boolean hasNotificationAccess() {
            String enabled = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
            if (enabled == null) return false;
            String me = new ComponentName(MainActivity.this, PaymentListener.class).flattenToString();
            for (String part : enabled.split(":")) if (part.equals(me)) return true;
            return false;
        }

        @JavascriptInterface
        public void openNotificationSettings() {
            runOnUiThread(() -> {
                Intent it;
                if (Build.VERSION.SDK_INT >= 30) {
                    it = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
                    it.putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(MainActivity.this, PaymentListener.class).flattenToString());
                    try { startActivity(it); return; } catch (Exception ignored) { }
                }
                openExternal(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> openExternal(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))));
        }

        @JavascriptInterface
        public boolean hasSmsPermission() { return hasSms(); }

        @JavascriptInterface
        public void requestSmsPermission() {
            runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS}, REQ_SMS));
        }

        @JavascriptInterface
        public boolean canPostNotifications() {
            return Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public String drainQueue() { return Store.drain(MainActivity.this); }

        @JavascriptInterface
        public String readSmsHistory(int days) {
            JSONArray out = new JSONArray();
            if (!hasSms()) return "[]";
            int d = Math.max(1, Math.min(days, 366));
            long since = System.currentTimeMillis() - d * 86400000L;
            try (Cursor cur = getContentResolver().query(Telephony.Sms.Inbox.CONTENT_URI,
                    new String[]{Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE},
                    Telephony.Sms.DATE + ">?", new String[]{String.valueOf(since)}, Telephony.Sms.DATE + " DESC")) {
                while (cur != null && cur.moveToNext() && out.length() < 5000) {
                    String from = cur.getString(0), body = cur.getString(1);
                    if (!SmsReceiver.isBankSender(from) || !Store.looksLikePayment(body)) continue;
                    JSONObject o = new JSONObject();
                    o.put("text", body);
                    o.put("ts", cur.getLong(2));
                    o.put("from", from);
                    out.put(o);
                }
            } catch (Exception ignored) {
            }
            return out.toString();
        }

        @JavascriptInterface
        public void shareText(String text, String title) {
            runOnUiThread(() -> {
                Intent it = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text).putExtra(Intent.EXTRA_SUBJECT, title);
                openExternal(Intent.createChooser(it, title));
            });
        }

        @JavascriptInterface
        public String appVersion() { return versionName(); }
    }
}
