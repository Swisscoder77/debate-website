import { useEffect, useRef, useState } from "react";
import socket from "./socket";

function App() {
  const [roomId, setRoomId] = useState("");
  const [users, setUsers] = useState([]);

  const localVideoRef = useRef(null);
  const streamRef = useRef(null);

  const peersRef = useRef({}); // userId -> RTCPeerConnection

  const rtcConfig = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
    ],
  };

  // ---------------- PEER HELPERS ----------------
  function createPeer(userId) {
    const peer = new RTCPeerConnection(rtcConfig);

    peer.ontrack = (event) => {
      const video = document.getElementById(userId);
      if (video) {
        video.srcObject = event.streams[0];
      }
    };

    peer.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit("ice-candidate", {
          candidate: event.candidate,
          to: userId,
        });
      }
    };

    return peer;
  }

  async function createOffer(peer, userId) {
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);

    socket.emit("offer", {
      offer,
      to: userId,
    });
  }

  // ---------------- CAMERA ----------------
  useEffect(() => {
    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        streamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      } catch (err) {
        console.error("Camera/mic access denied:", err);
      }
    };

    start();
  }, []);

  // ---------------- SOCKET ----------------
  useEffect(() => {
    socket.on("users", (usersList) => {
      setUsers(usersList);
      if (!streamRef.current) return;

      usersList.forEach((userId) => {
        if (userId === socket.id) return;
        if (peersRef.current[userId]) return;

        const peer = createPeer(userId);
        peersRef.current[userId] = peer;

        // Nur ein Teilnehmer erstellt ein Offer (niedrigere ID)
        if (socket.id < userId) {
          streamRef.current.getTracks().forEach((track) => {
            peer.addTrack(track, streamRef.current);
          });
          createOffer(peer, userId);
        }
      });
    });

    socket.on("offer", async ({ offer, from }) => {
      let peer = peersRef.current[from];

      if (!peer) {
        peer = createPeer(from);
        peersRef.current[from] = peer;
      }

      // Eigene Tracks hinzufügen, falls noch nicht geschehen
      if (peer.getSenders().length === 0 && streamRef.current) {
        streamRef.current.getTracks().forEach((track) => {
          peer.addTrack(track, streamRef.current);
        });
      }

      await peer.setRemoteDescription(offer);

      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);

      socket.emit("answer", { answer, to: from });
    });

    socket.on("answer", async ({ answer, from }) => {
      const peer = peersRef.current[from];
      if (peer) {
        await peer.setRemoteDescription(answer);
      }
    });

    socket.on("ice-candidate", async ({ candidate, from }) => {
      try {
        const peer = peersRef.current[from];
        if (peer) {
          await peer.addIceCandidate(candidate);
        }
      } catch (e) {
        console.log("ICE error:", e);
      }
    });

    socket.on("user-disconnected", (userId) => {
      const peer = peersRef.current[userId];
      if (peer) {
        peer.close();
        delete peersRef.current[userId];
      }
      setUsers((prev) => prev.filter((id) => id !== userId));
    });

    return () => {
      socket.removeAllListeners();
      Object.values(peersRef.current).forEach((peer) => peer.close());
      peersRef.current = {};
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------- JOIN ----------------
  const joinRoom = () => {
    socket.emit("join-room", roomId);
  };

  return (
    <div style={{ padding: 40 }}>
      <h1>Debate Platform</h1>

      <input
        value={roomId}
        onChange={(e) => setRoomId(e.target.value)}
        placeholder="Room"
      />

      <button onClick={joinRoom}>Join</button>

      <h2>Ich</h2>
      <video
        ref={localVideoRef}
        autoPlay
        playsInline
        muted
        style={{ width: 200 }}
      />

      <h2>Andere Teilnehmer</h2>

      {users.map((userId) => (
        userId !== socket.id && (
          <video
            key={userId}
            id={userId}
            autoPlay
            playsInline
            style={{
              width: 200,
              margin: 10,
              border: "2px solid black",
            }}
          />
        )
      ))}
    </div>
  );
}

export default App;