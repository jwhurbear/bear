import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { STORAGE_LABEL } from "./data";
import {
  applyProductName,
  emptyDraft,
  recognizePhoto,
  stockFromDraft,
  type InboundDraft,
} from "./recognize";
import type { InventoryLot, StoragePlace } from "./types";

type Mode = "camera" | "manual";

export function CameraInbound({
  mode,
  onClose,
  onSave,
}: {
  mode: Mode;
  onClose: () => void;
  onSave: (lot: InventoryLot) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<InboundDraft | null>(
    mode === "manual" ? emptyDraft({ method: "직접 입력", message: "상품 정보를 입력한 뒤 저장하세요." }) : null,
  );

  const live = mode === "camera" && !draft && !busy && !preview;
  const capturing = live;

  const attachStream = useCallback((video: HTMLVideoElement, stream: MediaStream) => {
    if (video.srcObject !== stream) video.srcObject = stream;
    void video.play().catch(() => {
      setCameraReady(false);
      setCameraError("카메라 화면을 재생하지 못했어요. 사진을 올려 주세요.");
    });
  }, []);

  const setVideoNode = useCallback(
    (node: HTMLVideoElement | null) => {
      videoRef.current = node;
      if (node && streamRef.current) attachStream(node, streamRef.current);
    },
    [attachStream],
  );

  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("이 브라우저에서는 카메라를 열 수 없어요. 사진을 올려 주세요.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) attachStream(videoRef.current, stream);
      } catch {
        setCameraReady(false);
        setCameraError("카메라를 열 수 없어요. 사진을 올려 주세요.");
      }
    };
    void start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [attachStream, live]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const runRecognize = async (blob: Blob, url: string) => {
    setPreview(url);
    setBusy(true);
    setDraft(null);
    stopCamera();
    try {
      const next = await recognizePhoto(blob);
      setDraft(next);
    } catch {
      setDraft(
        emptyDraft({
          message: "인식에 실패했어요. 상품을 직접 입력해 주세요.",
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    void runRecognize(file, url);
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) {
      setCameraReady(false);
      setCameraError("카메라 화면이 아직 준비되지 않았어요. 사진을 올려 주세요.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.92),
    );
    if (!blob) return;
    await runRecognize(blob, canvas.toDataURL("image/jpeg", 0.92));
  };

  const save = () => {
    if (!draft) return;
    const stock = stockFromDraft(draft);
    if (!stock || !draft.expiresAt) return;
    const lot: InventoryLot = {
      id: `l${Date.now()}-${stock.ingredientId}`,
      ingredientId: stock.ingredientId,
      name: draft.productName.trim() || stock.name,
      qty: stock.qty,
      unit: stock.unit,
      expiresAt: draft.expiresAt,
      estimated: false,
      storagePlace: draft.storagePlace,
      brand: draft.brand.trim() || undefined,
      purchasedAt: draft.purchasedAt || undefined,
    };
    onSave(lot);
  };

  const canSave = Boolean(draft && stockFromDraft(draft) && draft.expiresAt);

  return (
    <Overlay
      title={mode === "manual" ? "식재료 입고" : "식재료 촬영 등록"}
      capture={capturing}
      onClose={() => {
        stopCamera();
        onClose();
      }}
    >
      {mode === "camera" && !draft && !busy && (
        <div className="camera-capture">
          <p className="lead camera-capture-lead">포장지, 바코드, 식재료를 프레임 안에 맞춰 주세요.</p>
          <div className="camera-stage">
            {preview ? (
              <img src={preview} alt="촬영한 식재료" />
            ) : cameraError ? null : (
              <video
                ref={setVideoNode}
                playsInline
                muted
                autoPlay
                onLoadedData={() => setCameraReady(true)}
                onPlaying={() => setCameraReady(true)}
              />
            )}
            {cameraError ? (
              <div className="camera-fallback" role="status">
                <strong>카메라를 시작할 수 없어요</strong>
                <p>{cameraError}</p>
                <p>아래 사진 올리기로 포장 사진을 넣을 수 있어요.</p>
              </div>
            ) : (
              <div className="camera-frame" aria-hidden="true">
                <span className="camera-frame-corner tl" />
                <span className="camera-frame-corner tr" />
                <span className="camera-frame-corner bl" />
                <span className="camera-frame-corner br" />
                <span className="camera-frame-hint">
                  {cameraReady ? "포장 · 바코드 · 식재료" : "카메라 준비 중"}
                </span>
              </div>
            )}
          </div>
          <div className="camera-actions">
            <button
              className="btn btn-primary"
              type="button"
              disabled={!cameraReady || Boolean(cameraError)}
              onClick={() => void capture()}
            >
              촬영
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => fileRef.current?.click()}
            >
              사진 올리기
            </button>
          </div>
          <input
            ref={fileRef}
            data-testid="camera-file"
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </div>
      )}

      {busy && (
        <div className="card" style={{ marginTop: 12 }}>
          {preview && <img className="camera-preview" src={preview} alt="인식 중인 사진" />}
          <strong>사진을 읽는 중이에요</strong>
          <p className="muted" style={{ marginBottom: 0 }}>
            바코드와 포장 글자를 확인하고 있습니다.
          </p>
        </div>
      )}

      {draft && (
        <ConfirmSheet
          draft={draft}
          preview={preview}
          canSave={canSave}
          onChange={setDraft}
          onRetake={
            mode === "camera"
              ? () => {
                  setDraft(null);
                  setPreview(null);
                  setBusy(false);
                  setCameraError(null);
                  setCameraReady(false);
                }
              : undefined
          }
          onSave={save}
        />
      )}
    </Overlay>
  );
}

function ConfirmSheet({
  draft,
  preview,
  canSave,
  onChange,
  onRetake,
  onSave,
}: {
  draft: InboundDraft;
  preview: string | null;
  canSave: boolean;
  onChange: (draft: InboundDraft) => void;
  onRetake?: () => void;
  onSave: () => void;
}) {
  const set = (patch: Partial<InboundDraft>) => onChange({ ...draft, ...patch });

  return (
    <div className="stack gap-12" data-testid="camera-confirm">
      <p className="lead">{draft.message}</p>
      {preview && <img className="camera-preview" src={preview} alt="확인할 사진" />}
      <div className={`card ${draft.status === "failed" ? "quiet" : "accent"}`}>
        <div className="eyebrow">
          {draft.status === "failed" ? "직접 입력" : "인식 결과 확인"}
        </div>
        <p className="muted" style={{ margin: "6px 0 0" }}>
          인식방법 · {draft.method}
          {draft.barcode ? ` · ${draft.barcode}` : ""}
        </p>
      </div>
      <div className="field">
        <label htmlFor="inbound-name">상품명</label>
        <input
          id="inbound-name"
          data-testid="inbound-name"
          value={draft.productName}
          onChange={(e) => onChange(applyProductName(draft, e.target.value))}
        />
      </div>
      <div className="field">
        <label htmlFor="inbound-brand">브랜드</label>
        <input
          id="inbound-brand"
          data-testid="inbound-brand"
          value={draft.brand}
          onChange={(e) => set({ brand: e.target.value })}
        />
      </div>
      <div className="row gap-8">
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="inbound-pack">용량</label>
          <input
            id="inbound-pack"
            data-testid="inbound-pack"
            type="number"
            min={0}
            step={0.1}
            value={draft.packQty}
            onChange={(e) => set({ packQty: e.target.value })}
          />
        </div>
        <div className="field" style={{ width: 96 }}>
          <label htmlFor="inbound-unit">단위</label>
          <select
            id="inbound-unit"
            value={draft.packUnit}
            onChange={(e) => set({ packUnit: e.target.value })}
          >
            {["g", "kg", "ml", "L", "개", "장", "모", "단", "병", "팩"].map((unit) => (
              <option key={unit}>{unit}</option>
            ))}
          </select>
        </div>
        <div className="field" style={{ width: 84 }}>
          <label htmlFor="inbound-count">수량</label>
          <input
            id="inbound-count"
            data-testid="inbound-count"
            type="number"
            min={1}
            step={1}
            value={draft.count}
            onChange={(e) => set({ count: e.target.value })}
          />
        </div>
      </div>
      <div className="row gap-8">
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="inbound-bought">구매일</label>
          <input
            id="inbound-bought"
            data-testid="inbound-bought"
            type="date"
            value={draft.purchasedAt}
            onChange={(e) => set({ purchasedAt: e.target.value })}
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="inbound-exp">소비기한</label>
          <input
            id="inbound-exp"
            data-testid="inbound-exp"
            type="date"
            value={draft.expiresAt}
            onChange={(e) => set({ expiresAt: e.target.value })}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="inbound-store">보관 장소</label>
        <select
          id="inbound-store"
          data-testid="inbound-store"
          value={draft.storagePlace}
          onChange={(e) => set({ storagePlace: e.target.value as StoragePlace })}
        >
          {(Object.keys(STORAGE_LABEL) as StoragePlace[]).map((k) => (
            <option key={k} value={k}>
              {STORAGE_LABEL[k]}
            </option>
          ))}
        </select>
      </div>
      {draft.produce && (
        <p className="muted">농산물은 무게와 날짜를 확인한 뒤 저장하세요.</p>
      )}
      <button
        className="btn btn-primary btn-block"
        type="button"
        data-testid="inbound-save"
        disabled={!canSave}
        onClick={onSave}
        style={{ opacity: canSave ? 1 : 0.45 }}
      >
        확인 후 재고 등록
      </button>
      {onRetake && (
        <button className="btn btn-ghost btn-block" type="button" onClick={onRetake}>
          다시 촬영
        </button>
      )}
    </div>
  );
}

function Overlay({
  title,
  onClose,
  children,
  capture = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  capture?: boolean;
}) {
  return (
    <div className={`overlay${capture ? " overlay-capture" : ""}`}>
      <div className="topbar">
        <button className="btn btn-secondary btn-sm" type="button" onClick={onClose}>
          닫기
        </button>
        <strong>{title}</strong>
      </div>
      <div className={`overlay-body${capture ? " overlay-body-capture" : ""}`}>{children}</div>
    </div>
  );
}
