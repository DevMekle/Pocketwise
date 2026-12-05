package app.pocketwise;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Reads payment notifications from UPI apps only. Notifications from every other app are ignored. */
public class PaymentListener extends NotificationListenerService {
    static final Set<String> UPI_APPS = new HashSet<>(Arrays.asList(
            "com.google.android.apps.nbu.paisa.user", // Google Pay
            "com.phonepe.app",                        // PhonePe
            "net.one97.paytm",                        // Paytm
            "in.org.npci.upiapp",                     // BHIM
            "com.dreamplug.androidapp",               // CRED
            "in.amazon.mShop.android.shopping",       // Amazon Pay
            "com.mobikwik_new",                       // MobiKwik
            "com.freecharge.android",                 // Freecharge
            "com.naviapp"                             // Navi
    ));

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || !UPI_APPS.contains(sbn.getPackageName())) return;
            Notification n = sbn.getNotification();
            if (n == null || n.extras == null) return;
            if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            Bundle e = n.extras;
            CharSequence title = e.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence big = e.getCharSequence(Notification.EXTRA_BIG_TEXT);
            CharSequence text = e.getCharSequence(Notification.EXTRA_TEXT);
            CharSequence bodyCs = big != null ? big : text;
            String body = bodyCs == null ? "" : bodyCs.toString();
            String all = (title == null ? "" : title.toString() + ". ") + body;
            if (!Store.looksLikePayment(all)) return;
            Store.add(this, "upi", all, sbn.getPostTime(), sbn.getPackageName());
        } catch (Exception ignored) {
            // Never crash the listener because of one odd notification.
        }
    }
}
