import { QRCodeSVG } from "qrcode.react";
import type { Texts } from "./texts.ts";
import type { Camera } from "./useCamera.ts";

/** The picture that belongs to the count. Without an open camera: the QR code that connects a phone. A click opens the same page here. */
export function CameraPanel({ t, room, camera }: { t: Texts; room: string; camera: Camera }) {
  if (camera.on && camera.image) {
    return (
      <div className="picture">
        <img src={camera.image} alt={t.picture} />
        {camera.problem && <p className="problem">{t.problems[camera.problem]}</p>}
      </div>
    );
  }
  const link = `${location.origin}/camera?room=${room}`;
  return (
    <div className="scan">
      <a href={link} target="_blank" rel="noopener" aria-label={t.openCamera}>
        <QRCodeSVG value={link} size={232} level="M" marginSize={2} fgColor="#17211B" />
      </a>
      <p>{camera.problem ? t.problems[camera.problem] : camera.phone ? t.waitingForPicture : t.scan}</p>
    </div>
  );
}
