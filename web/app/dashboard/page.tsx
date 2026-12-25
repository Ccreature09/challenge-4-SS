"use client";

import { useEffect, useRef, useState } from "react";

export default function BroadcasterDashboard() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [status, setStatus] = useState<
    "idle" | "connecting" | "live" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    "environment",
  );
  const [isMuted, setIsMuted] = useState(false);

  // Custom push notification fields (pre-filled defaults)
  const [notifTitle, setNotifTitle] = useState("🔴 Live Now!");
  const [notifBody, setNotifBody] = useState(
    "New sneaker drop just started — tap to watch.",
  );

  // Replace with your Caddy-proxied MediaMTX WHIP endpoint in production
  const WHIP_URL =
    process.env.NEXT_PUBLIC_WHIP_URL || "http://localhost:8889/live/whip";

  // 1. Start local camera preview on load (or when flipping camera)
  const startPreview = async (mode: "environment" | "user") => {
    try {
      // Stop any previous tracks first
      streamRef.current?.getTracks().forEach((t) => t.stop());

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: mode,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: true,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setErrorMsg("");
    } catch (err) {
      setErrorMsg(
        "Camera/mic permission denied. Make sure you are on HTTPS (or localhost).",
      );
    }
  };

  useEffect(() => {
    startPreview(facingMode);
    return () => {
      stopBroadcast();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [facingMode]);

  // 2. Push stream to MediaMTX via WHIP
  const goLive = async () => {
    if (!streamRef.current) {
      setErrorMsg("No camera stream available.");
      return;
    }

    setStatus("connecting");
    setErrorMsg("");

    try {
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      });
      pcRef.current = pc;

      // Add camera + mic tracks to the WebRTC connection
      streamRef.current.getTracks().forEach((track) => {
        const sender = pc.addTrack(track, streamRef.current!);
        // Cap video bitrate to ~1.5 Mbps for Wi-Fi stability & VPS bandwidth
        if (track.kind === "video") {
          const params = sender.getParameters();
          if (!params.encodings || params.encodings.length === 0) {
            params.encodings = [{}];
          }
          params.encodings[0].maxBitrate = 1_500_000;
          sender.setParameters(params).catch(() => {});
        }
      });

      // Force the browser to send H.264 instead of VP8 so MediaMTX can convert to LL-HLS
      const videoTransceiver = pc
        .getTransceivers()
        .find((t) => t.sender.track?.kind === "video");

      if (
        videoTransceiver &&
        typeof RTCRtpSender.getCapabilities === "function"
      ) {
        const h264Codecs =
          RTCRtpSender.getCapabilities("video")?.codecs.filter(
            (c) => c.mimeType.toLowerCase() === "video/h264",
          ) ?? [];

        if (h264Codecs.length > 0) {
          videoTransceiver.setCodecPreferences(h264Codecs);
        }
      }

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          setStatus("live");
        } else if (
          pc.connectionState === "failed" ||
          pc.connectionState === "disconnected"
        ) {
          setStatus("error");
          setErrorMsg("Connection lost. Check Wi-Fi and try again.");
        }
      };

      // Create SDP offer and wait briefly for ICE gathering
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === "complete") return resolve();
        const checkState = () => {
          if (pc.iceGatheringState === "complete") {
            pc.removeEventListener("icegatheringstatechange", checkState);
            resolve();
          }
        };
        pc.addEventListener("icegatheringstatechange", checkState);
        // Fallback timeout so Safari doesn't hang forever
        setTimeout(resolve, 1500);
      });

      // POST the SDP offer directly to MediaMTX's WHIP endpoint
      const res = await fetch(`${WHIP_URL}?key=secret123`, {
        method: "POST",
        headers: { "Content-Type": "application/sdp" },
        body: pc.localDescription?.sdp,
      });

      if (!res.ok) {
        throw new Error(
          `Stream rejected (${res.status}). Check your stream key.`,
        );
      }

      const answerSdp = await res.text();
      await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });

      // Optional: trigger your Web Push notification route once live
      await fetch("/api/push/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: notifTitle, body: notifBody }),
      }).catch(() => {});
    } catch (err: any) {
      setStatus("error");
      setErrorMsg(err.message || "Failed to start stream.");
      pcRef.current?.close();
      pcRef.current = null;
    }
  };

  // 3. Stop broadcasting
  const stopBroadcast = () => {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setStatus("idle");
  };

  const toggleMute = () => {
    const audioTrack = streamRef.current?.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setIsMuted(!audioTrack.enabled);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 bg-neutral-950 p-4 text-white">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">Go Live</h1>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            status === "live"
              ? "bg-red-600"
              : status === "connecting"
                ? "bg-amber-500"
                : "bg-neutral-700"
          }`}
        >
          {status.toUpperCase()}
        </span>
      </div>

      {/* Vertical camera preview */}
      <div className="relative aspect-9/16 w-full overflow-hidden rounded-xl bg-black">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="h-full w-full object-cover"
        />
      </div>

      {errorMsg && <p className="text-sm text-red-400">{errorMsg}</p>}

      {/* Custom Push Notification Inputs */}
      <div className="flex flex-col gap-2 rounded-lg bg-neutral-900 p-3">
        <label className="text-xs text-neutral-400">
          Push Notification Title
        </label>
        <input
          type="text"
          maxLength={50}
          value={notifTitle}
          onChange={(e) => setNotifTitle(e.target.value)}
          className="rounded bg-neutral-800 px-3 py-2 text-sm text-white"
        />
        <label className="text-xs text-neutral-400">
          Push Notification Message
        </label>
        <input
          type="text"
          maxLength={120}
          value={notifBody}
          onChange={(e) => setNotifBody(e.target.value)}
          className="rounded bg-neutral-800 px-3 py-2 text-sm text-white"
        />
      </div>

      {/* Controls */}
      <div className="flex gap-2">
        <button
          onClick={() =>
            setFacingMode((m) => (m === "environment" ? "user" : "environment"))
          }
          className="flex-1 rounded-lg bg-neutral-800 py-3 text-sm font-medium"
        >
          Flip Camera
        </button>
        <button
          onClick={toggleMute}
          className="flex-1 rounded-lg bg-neutral-800 py-3 text-sm font-medium"
        >
          {isMuted ? "Unmute Mic" : "Mute Mic"}
        </button>
      </div>

      {status === "live" || status === "connecting" ? (
        <button
          onClick={stopBroadcast}
          className="w-full rounded-lg bg-neutral-700 py-3 font-semibold"
        >
          End Stream
        </button>
      ) : (
        <button
          onClick={goLive}
          className="w-full rounded-lg bg-red-600 py-3 font-semibold"
        >
          Go Live
        </button>
      )}
    </main>
  );
}
