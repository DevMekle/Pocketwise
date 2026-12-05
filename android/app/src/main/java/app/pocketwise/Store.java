package app.pocketwise;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.regex.Pattern;

/** Holds captured payment messages on the phone until the app reads them. Nothing leaves the device. */
final class Store {
    private static final String PREFS = "pocketwise_queue";
    private static final int MAX_QUEUE = 500;
    private static final int MAX_RECENT = 300;

    static final Pattern MONEY = Pattern.compile("(?i)(rs\\.?|inr|₹)\\s*[0-9]");
    static final Pattern ACTION = Pattern.compile("(?i)(debited|credited|spent|paid|sent|received|withdrawn|withdrawal|due|emi|purchase|payment|transferred)");

    private Store() {}

    static boolean looksLikePayment(String text) {
        return text != null && MONEY.matcher(text).find() && ACTION.matcher(text).find();
    }

    static synchronized void add(Context c, String source, String text, long ts, String from) {
        if (text == null) return;
        text = text.trim();
        if (text.isEmpty()) return;
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        // The same notification is often posted several times while a payment completes.
        String key = Integer.toHexString((source + "|" + text + "|" + (ts / 300000L)).hashCode());
        String recent = p.getString("recent", "");
        if (("," + recent + ",").contains("," + key + ",")) return;
        try {
            JSONArray q = new JSONArray(p.getString("q", "[]"));
            JSONObject o = new JSONObject();
            o.put("source", source);
            o.put("text", text);
            o.put("ts", ts);
            o.put("from", from == null ? "" : from);
            q.put(o);
            while (q.length() > MAX_QUEUE) q.remove(0);
            String[] parts = recent.isEmpty() ? new String[0] : recent.split(",");
            StringBuilder sb = new StringBuilder();
            for (int i = Math.max(0, parts.length - (MAX_RECENT - 1)); i < parts.length; i++) sb.append(parts[i]).append(',');
            sb.append(key);
            p.edit().putString("q", q.toString()).putString("recent", sb.toString()).apply();
        } catch (JSONException e) {
            return;
        }
        MainActivity.onCaptured(c);
    }

    static synchronized String drain(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String q = p.getString("q", "[]");
        p.edit().putString("q", "[]").apply();
        return q;
    }
}
