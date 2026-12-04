package __PACKAGE__;

import android.Manifest;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;
import org.vosk.LibVosk;
import org.vosk.LogLevel;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.RecognitionListener;
import org.vosk.android.SpeechService;
import org.vosk.android.StorageService;

@CapacitorPlugin(name = "AndroidSpeech", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class AndroidSpeechPlugin extends Plugin implements RecognitionListener {
    private static final String MODEL_ASSET = "model-fa-0.42";
    private static final float SAMPLE_RATE = 16000.0f;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Model model;
    private Recognizer recognizer;
    private SpeechService speechService;
    private boolean loadingModel = false;
    private boolean listening = false;
    private StringBuilder finalText = new StringBuilder();

    @PluginMethod
    public void start(PluginCall call) {
        mainHandler.post(() -> {
            if (listening && speechService != null) {
                JSObject result = new JSObject();
                result.put("listening", true);
                result.put("continuous", true);
                result.put("offline", true);
                result.put("engine", "vosk-fa-0.42");
                call.resolve(result);
                return;
            }
            if (loadingModel) {
                call.reject("موتور تشخیص گفتار فارسی هنوز در حال آماده‌سازی است؛ چند لحظه صبر کنید.");
                return;
            }
            if (getPermissionState("microphone") != PermissionState.GRANTED) {
                requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
                return;
            }
            prepareAndStart(call);
        });
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        mainHandler.post(() -> {
            if (getPermissionState("microphone") == PermissionState.GRANTED) {
                prepareAndStart(call);
            } else {
                call.reject("اجازه دسترسی به میکروفون داده نشد.");
            }
        });
    }

    private void prepareAndStart(PluginCall call) {
        if (model != null) {
            startListening(call);
            return;
        }
        loadingModel = true;
        LibVosk.setLogLevel(LogLevel.WARNINGS);
        StorageService.unpack(
            getContext(),
            MODEL_ASSET,
            MODEL_ASSET,
            loadedModel -> mainHandler.post(() -> {
                loadingModel = false;
                model = loadedModel;
                startListening(call);
            }),
            exception -> mainHandler.post(() -> {
                loadingModel = false;
                call.reject("بارگذاری موتور آفلاین فارسی ناموفق بود: " + exception.getMessage(), exception);
            })
        );
    }

    private void startListening(PluginCall call) {
        try {
            finalText = new StringBuilder();
            recognizer = new Recognizer(model, SAMPLE_RATE);
            speechService = new SpeechService(recognizer, SAMPLE_RATE);
            if (!speechService.startListening(this)) {
                speechService.shutdown();
                speechService = null;
                closeRecognizer();
                call.reject("میکروفون در حال استفاده است یا امکان شروع شنیدن وجود ندارد.");
                return;
            }
            listening = true;
            JSObject result = new JSObject();
            result.put("listening", true);
            result.put("continuous", true);
            result.put("offline", true);
            result.put("engine", "vosk-fa-0.42");
            call.resolve(result);
        } catch (Exception error) {
            listening = false;
            if (speechService != null) {
                try { speechService.shutdown(); } catch (Exception ignored) { }
                speechService = null;
            }
            closeRecognizer();
            call.reject("شروع میکروفون آفلاین ممکن نشد: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        mainHandler.post(() -> {
            SpeechService current = speechService;
            speechService = null;
            listening = false;
            if (current != null) {
                try {
                    current.stop();
                    current.shutdown();
                    closeRecognizer();
                } catch (Exception error) {
                    call.reject("توقف میکروفون با خطا روبه‌رو شد: " + error.getMessage(), error);
                    return;
                }
            }
            // Vosk posts its final partial segment to the main thread when the
            // recording thread exits. Resolve after that callback has had time to run.
            mainHandler.postDelayed(() -> {
                JSObject result = new JSObject();
                result.put("stopped", true);
                result.put("text", finalText.toString().trim());
                result.put("offline", true);
                result.put("engine", "vosk-fa-0.42");
                call.resolve(result);
            }, 250);
        });
    }

    private String extractJsonText(String hypothesis, String key) {
        try {
            return new JSONObject(hypothesis == null ? "{}" : hypothesis).optString(key, "").trim();
        } catch (Exception ignored) {
            return "";
        }
    }

    private void appendFinal(String value) {
        if (value == null || value.trim().isEmpty()) return;
        String clean = value.trim();
        if (finalText.length() > 0) finalText.append(' ');
        finalText.append(clean);
        JSObject event = new JSObject();
        event.put("text", clean);
        notifyListeners("result", event);
    }

    @Override
    public void onPartialResult(String hypothesis) {
        String value = extractJsonText(hypothesis, "partial");
        if (value.isEmpty()) return;
        JSObject event = new JSObject();
        event.put("text", value);
        notifyListeners("partialResult", event);
    }

    @Override
    public void onResult(String hypothesis) {
        appendFinal(extractJsonText(hypothesis, "text"));
    }

    @Override
    public void onFinalResult(String hypothesis) {
        appendFinal(extractJsonText(hypothesis, "text"));
    }

    @Override
    public void onError(Exception error) {
        listening = false;
        JSObject event = new JSObject();
        event.put("message", "خطای موتور تشخیص گفتار آفلاین: " + (error == null ? "نامشخص" : error.getMessage()));
        notifyListeners("speechError", event);
        SpeechService current = speechService;
        speechService = null;
        if (current != null) {
            try { current.shutdown(); } catch (Exception ignored) { }
        }
        closeRecognizer();
    }

    @Override
    public void onTimeout() {
        // The continuous SpeechService is started without a timeout. This callback
        // is retained for API compatibility and intentionally does not stop listening.
    }

    private void closeRecognizer() {
        Recognizer current = recognizer;
        recognizer = null;
        if (current != null) {
            try { current.close(); } catch (Exception ignored) { }
        }
    }

    @Override
    protected void handleOnDestroy() {
        listening = false;
        SpeechService current = speechService;
        speechService = null;
        if (current != null) {
            try { current.stop(); } catch (Exception ignored) { }
            try { current.shutdown(); } catch (Exception ignored) { }
        }
        closeRecognizer();
        if (model != null) {
            try { model.close(); } catch (Exception ignored) { }
            model = null;
        }
        super.handleOnDestroy();
    }
}
