package io.mosip.residentapp;

import android.content.Context;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Properties;

import io.mosip.vercred.vcverifier.issuertrust.IssuerTrustConfig;
import io.mosip.vercred.vcverifier.issuertrust.IssuerTrustVerifier;

/**
 * Switches on the issuer-trust check (Root CA, Sub-CA, signed registry) of vc-verifier for this app.
 *
 * Settings come from the bundled asset folder {@code erl-trust/}:
 * {@code config.properties} (mode = OFF | WARN | ENFORCE, root = file name, registry = https URL of the signed .jws)
 * and the pinned root certificate. The root is part of the app and is never downloaded.
 * Without that folder, or with mode=OFF, the wallet verifies credentials exactly as before.
 * With a folder that cannot be used the app fails (it does not quietly continue without the check).
 */
final class IssuerTrustBootstrap {
    private static final String TAG = "IssuerTrust";
    private static final String DIR = "erl-trust";
    private static boolean done = false;

    private IssuerTrustBootstrap() {}

    static synchronized void init(Context context) {
        if (done) return;
        done = true;
        try {
            String[] files = context.getAssets().list(DIR);
            if (files == null || files.length == 0) {
                Log.i(TAG, "no " + DIR + " asset, issuer trust is off");
                return;
            }
            Properties config = new Properties();
            try (InputStream in = context.getAssets().open(DIR + "/config.properties")) {
                config.load(in);
            }
            String mode = config.getProperty("mode", "OFF").trim();
            String registry = config.getProperty("registry", "").trim();
            String rootFile = config.getProperty("root", "root.pem").trim();
            String rootPem = readAsset(context, DIR + "/" + rootFile);

            IssuerTrustVerifier verifier = IssuerTrustConfig.configure(rootPem, registry, mode);
            if (verifier == null) {
                Log.i(TAG, "issuer trust mode is " + mode);
                return;
            }
            Log.i(TAG, "issuer trust " + mode + ", registry " + registry);
            // The wallet gives a verification a few seconds, so fetch the registry before the first credential arrives.
            Thread warmUp = new Thread(() -> {
                try {
                    verifier.warmUp();
                    Log.i(TAG, "trust registry loaded");
                } catch (Exception e) {
                    Log.w(TAG, "trust registry not loaded yet, it is retried on the next check: " + e);
                }
            }, "issuer-trust-warm-up");
            warmUp.setDaemon(true);
            warmUp.start();
        } catch (IOException | RuntimeException e) {
            throw new IllegalStateException("issuer trust is configured but cannot be set up: " + e.getMessage(), e);
        }
    }

    private static String readAsset(Context context, String path) throws IOException {
        try (InputStream in = context.getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }
}
