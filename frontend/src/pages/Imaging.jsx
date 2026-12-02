import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { Alert, Button, Card, EmptyState, Field, Modal, PageHeader, StatusBadge } from '../ui';
import { IconImaging, IconUpload, IconSparkles } from '../icons';

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];

// Fetches image bytes through an authenticated request and renders them.
function AuthImage({ imageId, className, alt }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl;
    api
      .get(`/images/${imageId}/file`, { responseType: 'blob' })
      .then((res) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(res.data);
        setUrl(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageId]);

  if (failed) return <div className={`empty ${className || ''}`} style={{ padding: 'var(--s-4)' }}>Preview unavailable</div>;
  if (!url) return <div className={`skeleton ${className || ''}`} style={{ width: 120, height: 90 }} />;
  return <img className={className} src={url} alt={alt} style={{ objectFit: 'cover' }} />;
}

export default function Imaging() {
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [imageType, setImageType] = useState('xray');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const inputRef = useRef(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setListError('');
    try {
      const res = await api.get('/images');
      setImages(res.data);
    } catch (err) {
      setListError(errorMessage(err, 'Could not load imaging.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const pickFile = (f) => {
    setUploadError('');
    if (!f) return;
    if (!ACCEPT.includes(f.type)) {
      setUploadError('Unsupported file type. Use JPEG, PNG or WebP.');
      return;
    }
    if (f.size > MAX_BYTES) {
      setUploadError('File is larger than the 10 MB limit.');
      return;
    }
    setFile(f);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(f));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!file) {
      setUploadError('Select an image to upload.');
      return;
    }
    setUploading(true);
    setUploadError('');
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('image_type', imageType);
      const res = await api.post('/images', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setImages((prev) => [res.data, ...prev]);
      setNotice(`Uploaded ${res.data.original_filename} to the imaging library.`);
      setFile(null);
      if (preview) URL.revokeObjectURL(preview);
      setPreview(null);
      if (inputRef.current) inputRef.current.value = '';
    } catch (err) {
      setUploadError(errorMessage(err, 'Upload failed.'));
    } finally {
      setUploading(false);
    }
  };

  const openImage = async (im) => {
    setSelected(im);
    setAnalysis(null);
    try {
      const res = await api.get(`/images/${im.id}/analysis`);
      setAnalysis(res.data);
    } catch (err) {
      setAnalysis({ note: errorMessage(err, 'Could not load analysis.') });
    }
  };

  return (
    <div>
      <PageHeader
        title="Medical imaging"
        subtitle="Upload images for the clinical record. Storage is access-controlled; files are never publicly served."
      />

      {/* Announce upload progress and results to assistive tech. */}
      <p className="sr-only" role="status">{uploading ? 'Uploading image…' : notice}</p>

      <div className="grid grid--2" style={{ alignItems: 'start' }}>
        <Card>
          <div className="eyebrow eyebrow--accent" style={{ marginBottom: 'var(--s-4)' }}>Upload to the record</div>
          <form onSubmit={submit}>
            <Field label="Image type" required>
              <select className="select" value={imageType} onChange={(e) => setImageType(e.target.value)}>
                <option value="xray">X-Ray</option>
                <option value="ct">CT Scan</option>
                <option value="mri">MRI</option>
                <option value="skin">Dermatology</option>
                <option value="fundus">Fundus</option>
              </select>
            </Field>

            <button
              type="button"
              className={`dropzone ${dragging ? 'is-drag' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files[0]); }}
              onClick={() => inputRef.current?.click()}
              aria-describedby="upload-help"
            >
              <IconUpload size={28} />
              <span style={{ display: 'block', marginTop: 8, fontWeight: 600 }}>{file ? file.name : 'Choose or drop an image'}</span>
              <span id="upload-help" className="subtle" style={{ display: 'block', fontSize: '0.82rem' }}>JPEG, PNG or WebP · up to 10 MB</span>
            </button>
            <input
              ref={inputRef}
              className="sr-only"
              type="file"
              accept={ACCEPT.join(',')}
              onChange={(e) => pickFile(e.target.files[0])}
              aria-label="Choose image file"
              tabIndex={-1}
            />

            {preview && (
              <div style={{ marginTop: 'var(--s-4)' }}>
                <img className="preview" src={preview} alt="Selected preview" />
              </div>
            )}

            {uploadError && <div style={{ marginTop: 'var(--s-4)' }}><Alert kind="error">{uploadError}</Alert></div>}

            <div style={{ marginTop: 'var(--s-4)' }}>
              <Button type="submit" block disabled={uploading || !file}>
                {uploading ? 'Uploading…' : 'Upload image'}
              </Button>
            </div>
          </form>

          <div style={{ marginTop: 'var(--s-4)' }}>
            <AiDisclaimer />
          </div>
        </Card>

        <div className="stack">
          <Card>
            <div className="card__head">
              <div className="card__title">Imaging library</div>
              <span className="subtle" style={{ fontSize: '0.82rem' }}>{images.length} image(s)</span>
            </div>

            {loading ? (
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }} aria-hidden="true">
                {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 132, borderRadius: 'var(--r-lg)' }} />)}
              </div>
            ) : listError ? (
              <Alert kind="error">{listError}</Alert>
            ) : images.length === 0 ? (
              <EmptyState icon={<IconImaging size={38} />} title="No images yet" message="Uploads will appear here." />
            ) : (
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
                {images.map((im) => (
                  <button
                    key={im.id}
                    className="card"
                    style={{ padding: 0, overflow: 'hidden', cursor: 'pointer', textAlign: 'left' }}
                    onClick={() => openImage(im)}
                  >
                    <AuthImage imageId={im.id} alt={im.original_filename} className="preview" />
                    <div style={{ padding: 'var(--s-2) var(--s-3)' }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {im.original_filename}
                      </div>
                      <div className="row" style={{ marginTop: 4 }}>
                        <StatusBadge status={im.analysis_status} />
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={!!selected}
        title={selected ? `Analysis · ${selected.original_filename}` : ''}
        onClose={() => setSelected(null)}
        footer={<Button variant="secondary" onClick={() => setSelected(null)}>Close</Button>}
      >
        {selected && (
          <div className="stack">
            <AuthImage imageId={selected.id} alt={selected.original_filename} className="preview" />
            <dl className="kv">
              <dt>Type</dt><dd>{selected.image_type}</dd>
              <dt>Size</dt><dd>{(selected.file_size / 1024).toFixed(0)} KB</dd>
              <dt>Status</dt><dd><StatusBadge status={selected.analysis_status} /></dd>
            </dl>
            {analysis && (
              analysis.analysis_status === 'completed' ? (
                <>
                  <div className="card__title">Model findings</div>
                  <ul className="findings">
                    {(analysis.findings || []).map((f, i) => <li key={i}><IconSparkles size={16} /> {f}</li>)}
                  </ul>
                  {analysis.recommendation && <p className="muted">{analysis.recommendation}</p>}
                </>
              ) : (
                <AiUnavailableNotice note={analysis.note} />
              )
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function AiDisclaimer() {
  return (
    <div className="ai-banner">
      <IconSparkles size={18} />
      <div>
        AI-assisted interpretation is only performed when a clinical model is explicitly configured.
        Without it, images are stored for clinician review — no results are invented. Findings are
        decision support, never a substitute for a qualified clinician.
      </div>
    </div>
  );
}

function AiUnavailableNotice({ note }) {
  return (
    <div className="ai-banner">
      <IconSparkles size={18} />
      <div>{note || 'No clinical AI model is connected on this deployment, so no automated interpretation is available for this image.'}</div>
    </div>
  );
}
