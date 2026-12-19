import { QRCodeSVG } from "qrcode.react";
import { type CSSProperties, useState } from "react";
import { Boxes } from "./Boxes.tsx";
import type { Texts } from "./texts.ts";
import type { Camera } from "./useCamera.ts";

/** The newest picture, with a frame around every product. Without an open camera: the QR code that connects a phone. A click opens the same page here. */
export function CameraPanel({ t, room, camera }: { t: Texts; room: string; camera: Camera }) {
  const [ratio, setRatio] = useState(3 / 4);
  if (camera.on && camera.image) {
    return (
      <div className="picture">
        <div className="shot" style={{ "--ratio": ratio } as CSSProperties}>
          <img src={camera.image} alt={t.picture} onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => setRatio(naturalWidth / naturalHeight)} />
          <Boxes t={t} boxes={camera.boxes} />
        </div>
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
