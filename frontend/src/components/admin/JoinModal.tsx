import { useMemo, useRef, useState } from 'react';
import { encode } from 'uqr';
import { ModalFrame } from '../ui/ModalFrame';
import { useOpenScreens } from '../../hooks/useShipData';
import { getJoinAddress, isThisDevice, parseAddress, saveJoinAddress } from '../../utils/join';
import '../../pages/admin/Admin.css';
import './JoinModal.css';

function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    // The standard asks for 4 blank modules around the code
    const { size, data } = encode(text, { border: 4 });
    const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('');
    return { size, path };
  }, [text]);
  return (
    <svg className="join__code" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`QR code for ${text}`} shapeRendering="crispEdges">
      <path d={path} />
    </svg>
  );
}

/** The code players scan to open the ship, and who is at which console. */
export function JoinModal({ shipId, onClose }: { shipId: string; onClose: () => void }) {
  const [typed, setTyped] = useState(getJoinAddress);
  const [copied, setCopied] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const { data: screens = [] } = useOpenScreens();

  const address = parseAddress(typed, window.location);
  const onlyHere = address !== null && isThisDevice(address);
  const link = address && !onlyHere ? `${address}/${shipId}` : null;

  // navigator.clipboard is missing on http, which is how most tables open the HUD
  const copy = () => {
    fieldRef.current!.select();
    const putLink = (e: ClipboardEvent) => {
      e.clipboardData!.setData('text/plain', link!);
      e.preventDefault();
    };
    document.addEventListener('copy', putLink, { once: true });
    setCopied(document.execCommand('copy'));
    document.removeEventListener('copy', putLink);
  };

  return (
    <ModalFrame label="Join the ship" className="modal-content join" onClose={onClose}>
      <div className="modal-header">
        <h2>Join the ship</h2>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">&times;</button>
      </div>
      <div className="modal-body">
        {onlyHere && (
          <p className="join__warning" role="status">
            <span aria-hidden="true">▲</span>
            <span>
              Phones can't open <strong>{new URL(address).hostname}</strong>. Type this computer's address on your
              network, for example 192.168.1.20.
            </span>
          </p>
        )}
        <div className="join__columns">
          <section>
            <h3 className="join__heading">Scan with a phone or tablet</h3>
            {link ? <QrCode text={link} /> : (
              <div className="join__no-code">The code appears when the address works for other devices</div>
            )}
            <div className="join__address">
              <input
                ref={fieldRef}
                type="text"
                inputMode="url"
                aria-label="Address of the HUD"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value);
                  setCopied(false);
                  // Not on blur, which never comes when Escape closes the dialog
                  const next = parseAddress(e.target.value, window.location);
                  if (next) saveJoinAddress(next);
                }}
                // Shows what the code holds, with the protocol and port that were filled in
                onBlur={() => address && setTyped(address)}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              <button type="button" className="btn" onClick={copy} disabled={!link} title="Copy the link that the code holds">
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </section>
          <section>
            <h3 className="join__heading">At the consoles</h3>
            {screens.length === 0 ? <p className="join__nobody">Nobody has joined yet</p> : (
              <ul className="join__screens">
                {screens.map((screen) => (
                  <li key={screen.id}>
                    {screen.name ? <span className="join__name">{screen.name}</span> : <em>No name given</em>}
                    <span className={`join__console ${screen.panel_name ? '' : 'join__console--none'}`}>
                      {screen.panel_name ?? 'Choosing a console'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </ModalFrame>
  );
}
