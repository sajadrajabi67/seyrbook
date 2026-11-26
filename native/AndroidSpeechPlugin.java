package __PACKAGE__;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

@CapacitorPlugin(name = "AndroidSpeech", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class AndroidSpeechPlugin extends Plugin {
    private SpeechRecognizer recognizer;
    private PluginCall stopCall;
    private boolean listening = false;
    private boolean recognitionRunning = false;
    private String finalText = "";
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Runnable restartTask;

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("microphone") != com.getcapacitor.PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        startAfterPermission(call);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == com.getcapacitor.PermissionState.GRANTED) {
            startAfterPermission(call);
        } else {
            call.reject("اجازه دسترسی به میکروفون داده نشد.");
        }
    }

    private void startAfterPermission(PluginCall call) {
        getActivity().runOnUiThread(() -> startAfterPermissionOnMainThread(call));
    }

    private void startAfterPermissionOnMainThread(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.reject("سرویس تشخیص گفتار روی این گوشی در دسترس نیست. لطفاً سرویس گفتار گوگل یا سرویس سازگار را نصب و فعال کنید.");
            return;
        }
        try {
            releaseRecognizer();
            finalText = "";
            stopCall = null;
            listening = true;
            recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {
                    recognitionRunning = true;
                    notifyListeners("speechReady", new JSObject());
                }
                @Override public void onBeginningOfSpeech() { }
                @Override public void onRmsChanged(float rmsdB) { }
                @Override public void onBufferReceived(byte[] buffer) { }
                @Override public void onEndOfSpeech() { }

                @Override public void onError(int error) {
                    recognitionRunning = false;
                    if (stopCall != null) {
                        listening = false;
                        finishStopCall(true, finalText);
                        releaseRecognizer();
                        return;
                    }
                    if (!listening) {
                        releaseRecognizer();
                        return;
                    }
                    // Android speech services often close a single recognition window after
                    // a pause. Keep the user's microphone session alive across those windows.
                    if (error == SpeechRecognizer.ERROR_NO_MATCH ||
                        error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                        scheduleNextRecognition();
                        return;
                    }
                    listening = false;
                    String message = errorMessage(error);
                    JSObject event = new JSObject();
                    event.put("message", message);
                    notifyListeners("speechError", event);
                    finishStopCall(false, message);
                    releaseRecognizer();
                }

                @Override public void onResults(Bundle results) {
                    recognitionRunning = false;
                    ArrayList<String> matches = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String segment = matches == null || matches.isEmpty() ? "" : matches.get(0).trim();
                    if (!segment.isEmpty()) {
                        finalText = finalText.isEmpty() ? segment : finalText + " " + segment;
                        JSObject event = new JSObject();
                        event.put("text", segment);
                        notifyListeners("result", event);
                    }
                    if (stopCall != null) {
                        listening = false;
                        finishStopCall(true, finalText);
                        releaseRecognizer();
                    } else if (listening) {
                        scheduleNextRecognition();
                    } else {
                        releaseRecognizer();
                    }
                }

                @Override public void onPartialResults(Bundle results) {
                    ArrayList<String> matches = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (matches != null && !matches.isEmpty()) {
                        JSObject event = new JSObject();
                        event.put("text", matches.get(0));
                        notifyListeners("partialResult", event);
                    }
                }
                @Override public void onEvent(int eventType, Bundle params) { }
            });

            startRecognitionWindow();
            JSObject result = new JSObject();
            result.put("listening", true);
            result.put("continuous", true);
            result.put("engine", "android");
            call.resolve(result);
        } catch (Exception error) {
            listening = false;
            releaseRecognizer();
            call.reject("شروع سرویس تشخیص گفتار اندروید ناموفق بود: " + error.getMessage(), error);
        }
    }

    private Intent createRecognitionIntent() {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "fa-IR");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "fa-IR");
        intent.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, false);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false);
        // Keep a single listening window open through ordinary speaking pauses.
        // These extras are honored by Google speech services on supported Android devices.
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 60000L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 45000L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 1000L);
        return intent;
    }

    private void startRecognitionWindow() {
        if (!listening || stopCall != null || recognizer == null) return;
        try {
            recognitionRunning = true;
            recognizer.startListening(createRecognitionIntent());
        } catch (Exception error) {
            recognitionRunning = false;
            listening = false;
            String message = "ادامه شنیدن صدا ممکن نشد: " + error.getMessage();
            JSObject event = new JSObject();
            event.put("message", message);
            notifyListeners("speechError", event);
            finishStopCall(false, message);
            releaseRecognizer();
        }
    }

    private void scheduleNextRecognition() {
        if (!listening || stopCall != null) return;
        if (restartTask != null) mainHandler.removeCallbacks(restartTask);
        restartTask = () -> {
            restartTask = null;
            if (listening && stopCall == null) startRecognitionWindow();
        };
        mainHandler.postDelayed(restartTask, 1000);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> stopOnMainThread(call));
    }

    private void stopOnMainThread(PluginCall call) {
        if (!listening) {
            JSObject result = new JSObject();
            result.put("stopped", true);
            result.put("text", finalText);
            call.resolve(result);
            return;
        }
        stopCall = call;
        if (restartTask != null) {
            mainHandler.removeCallbacks(restartTask);
            restartTask = null;
        }
        if (!recognitionRunning || recognizer == null) {
            listening = false;
            finishStopCall(true, finalText);
            releaseRecognizer();
            return;
        }
        try {
            recognizer.stopListening();
        } catch (Exception error) {
            listening = false;
            finishStopCall(true, finalText);
            releaseRecognizer();
        }
    }

    private void finishStopCall(boolean success, String value) {
        PluginCall pending = stopCall;
        stopCall = null;
        if (pending == null) return;
        if (!success) {
            pending.reject(value);
            return;
        }
        JSObject result = new JSObject();
        result.put("stopped", true);
        result.put("text", value == null ? "" : value);
        result.put("engine", "android");
        pending.resolve(result);
    }

    private String errorMessage(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_AUDIO: return "خطا در دریافت صدای میکروفون.";
            case SpeechRecognizer.ERROR_CLIENT: return "سرویس تشخیص گفتار متوقف شد؛ دوباره تلاش کنید.";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "اجازه میکروفون داده نشده است.";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "ارتباط اینترنت یا سرویس گفتار برقرار نیست.";
            case SpeechRecognizer.ERROR_NO_MATCH: return "گفتاری تشخیص داده نشد؛ واضح‌تر و نزدیک‌تر به میکروفون صحبت کنید.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "سرویس گفتار مشغول است؛ چند لحظه بعد دوباره تلاش کنید.";
            case SpeechRecognizer.ERROR_SERVER: return "سرویس گفتار پاسخ مناسبی نداد.";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "صدایی دریافت نشد.";
            default: return "خطای سرویس تشخیص گفتار اندروید (کد " + code + ").";
        }
    }

    private void releaseRecognizer() {
        if (restartTask != null) {
            mainHandler.removeCallbacks(restartTask);
            restartTask = null;
        }
        recognitionRunning = false;
        SpeechRecognizer current = recognizer;
        recognizer = null;
        if (current != null) {
            try { current.destroy(); } catch (Exception ignored) { }
        }
    }

    @Override
    protected void handleOnDestroy() {
        listening = false;
        if (stopCall != null) {
            stopCall.reject("صفحه تشخیص گفتار بسته شد.");
            stopCall = null;
        }
        releaseRecognizer();
        super.handleOnDestroy();
    }
}
