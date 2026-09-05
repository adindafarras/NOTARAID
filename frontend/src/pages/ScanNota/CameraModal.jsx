// Modal kamera device via Browser Camera API. Kalau izin ditolak/gagal, beritahu parent lalu tutup sendiri.
import { useEffect, useRef } from 'react';
import xIcon from '../../assets/x.svg';
import useBodyScrollLock from '../../utils/useBodyScrollLock';
import './CameraModal.css';

export default function CameraModal({ onCapture, onClose, onPermissionDenied }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  useBodyScrollLock(true);

  // Minta akses kamera saat modal dibuka, stop stream saat unmount.
  useEffect(() => {
    let cancelled = false;

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError'
            ? 'Izin kamera ditolak. Gunakan tombol Upload Nota JPEG/PNG sebagai alternatif.'
            : 'Kamera tidak dapat diakses. Gunakan tombol Upload Nota JPEG/PNG sebagai alternatif.';
        onPermissionDenied(message);
        onClose();
      });

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ambil frame video saat ini jadi file JPEG.
  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `nota-${Date.now()}.jpg`, { type: 'image/jpeg' });
        onCapture(file);
      },
      'image/jpeg',
      0.92
    );
  };

  return (
    <div className="camera-overlay">
      <button className="camera-close" onClick={onClose} aria-label="Tutup kamera">
        <img src={xIcon} alt="Tutup" />
      </button>
      <video ref={videoRef} autoPlay playsInline muted className="camera-video" />
      <span className="camera-hint">Arahkan kamera ke nota, lalu tekan tombol untuk mengambil foto</span>
      <button className="camera-shutter" onClick={handleCapture} aria-label="Ambil foto nota" />
    </div>
  );
}
