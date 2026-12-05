package app.pocketwise;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

/** Picks up new SMS from bank sender IDs only. Messages from phone numbers are ignored. */
public class SmsReceiver extends BroadcastReceiver {

    /** Indian bank and business SMS come from letter IDs such as VM-HDFCBK or AX-SBIUPI-S, never from a phone number. */
    static boolean isBankSender(String from) {
        if (from == null) return false;
        String f = from.trim();
        if (f.isEmpty() || f.startsWith("+")) return false;
        return f.matches(".*[A-Za-z].*") && f.matches("[A-Za-z0-9-]{4,20}");
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        if (intent == null || !Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        try {
            SmsMessage[] msgs = Telephony.Sms.Intents.getMessagesFromIntent(intent);
            if (msgs == null || msgs.length == 0 || msgs[0] == null) return;
            String from = msgs[0].getOriginatingAddress();
            if (!isBankSender(from)) return;
            StringBuilder b = new StringBuilder();
            for (SmsMessage m : msgs) if (m != null && m.getMessageBody() != null) b.append(m.getMessageBody());
            String text = b.toString();
            if (!Store.looksLikePayment(text)) return;
            Store.add(c, "sms", text, msgs[0].getTimestampMillis(), from);
        } catch (Exception ignored) {
        }
    }
}
