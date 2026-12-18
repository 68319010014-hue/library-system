import { useEffect, useRef, useState } from "react";

const BARCODE_FORMATS = ["ean_13", "ean_8", "code_128", "code_39", "qr_code"];

// Input for USB barcode scanners (they type digits and press Enter).
// Also supports camera scanning through the browser BarcodeDetector API when available.
export default function ScannerInput({ onScan, placeholder = "ยิงบาร์โค้ด ISBN แล้วกด Enter..." }) {
  const [value, setValue] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const supported = typeof window !== "undefined" && "BarcodeDetector" in window;

  function submit(raw) {
    const text = String(raw || "").trim();
    if (!text) return;
    onScan(text);
  }

  function stopCamera() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  useEffect(() => stopCamera, []);

  async function openCamera() {
    setCameraError("");
    if (!supported) {
      setCameraError("เบราว์เซอร์นี้ไม่รองรับการสแกนด้วยกล้อง กรุณาใช้เครื่องสแกนบาร์โค้ดหรือพิมพ์ ISBN");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(async () => {
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
        let detector;
        try {
          detector = new window.BarcodeDetector({ formats: BARCODE_FORMATS });
        } catch (err) {
          stopCamera();
          setCameraOpen(false);
          setCameraError(`เบราว์เซอร์นี้ไม่รองรับการสแกนรูปแบบนี้: ${err.message}`);
          return;
        }
        timerRef.current = setInterval(async () => {
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length && codes[0].rawValue) {
              const raw = codes[0].rawValue;
              stopCamera();
              setCameraOpen(false);
              submit(raw);
            }
          } catch {
            // ignore single-frame detection errors
          }
        }, 300);
      });
    } catch (err) {
      setCameraError(`เปิดกล้องไม่สำเร็จ: ${err.message}`);
    }
  }

  function closeCamera() {
    stopCamera();
    setCameraOpen(false);
  }

  return (
    <div className="scanner">
      <form
        className="scanner-row"
        onSubmit={(e) => {
          e.preventDefault();
          submit(value);
        }}
      >
        <input
          className="input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          aria-label="ช่องสแกนบาร์โค้ด ISBN"
        />
        <button type="submit" className="btn btn-secondary">ค้นหา</button>
        <button type="button" className="btn btn-outline" onClick={cameraOpen}>
          สแกนด้วยกล้อง
        </button>
      </form>
      {cameraError && <p className="field-error">{cameraError}</p>}
      {cameraOpen && (
        <div className="camera-overlay" role="dialog" aria-label="สแกนบาร์โค้ดด้วยกล้อง">
          <div className="camera-box">
            <video ref={videoRef} muted playsInline />
            <p>เล็งบาร์โค้ด ISBN หรือ QR Code ให้อยู่ในกรอบ</p>
            <button type="button" className="btn btn-secondary" onClick={closeCamera}>ปิดกล้อง</button>
          </div>
        </div>
      )}
    </div>
  );
}
