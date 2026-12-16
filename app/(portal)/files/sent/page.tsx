"use client";

import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { deleteFile, downloadFile, downloadFilesAsZip, listSentShares, SOCKET_URL, type ApiFileShare } from "@/components/api";
import { FileImagePreview } from "@/components/file-image-preview";
import { PageHeader } from "@/components/portal-ui";
import { usePortal } from "@/components/portal-context";

function ShareReadReceipt({ seenAt }: { seenAt?: string | null }) {
	return <span className={`share-read-receipt${seenAt ? " is-seen" : ""}`} aria-label={seenAt ? `Seen ${new Date(seenAt).toLocaleString()}` : "Sent"} title={seenAt ? `Seen ${new Date(seenAt).toLocaleString()}` : "Sent"}>✓✓</span>;
}

type SentFile = { fileId: string; filename: string };

export default function SentFilesPage() {
	const { user, orders } = usePortal();
	const [shares, setShares] = useState<ApiFileShare[]>([]);
	const [error, setError] = useState("");
	const [deletingFileId, setDeletingFileId] = useState("");
	const [deletedFileIds, setDeletedFileIds] = useState<string[]>([]);
	const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
	const [downloadingFiles, setDownloadingFiles] = useState(false);
	const seenReceiptTimes = useRef(new Map<string, string>());

	useEffect(() => {
		void listSentShares()
			.then((loadedShares) => setShares(loadedShares.map((share) => {
				const seenAt = seenReceiptTimes.current.get(share._id);
				return seenAt ? { ...share, seenAt } : share;
			})))
			.catch((requestError) => setError(requestError instanceof Error ? requestError.message : "Unable to load sent files."));
	}, []);

	useEffect(() => {
		const token = localStorage.getItem("skillsEdgeToken");
		if (!token) return;
		const socket = io(SOCKET_URL, { auth: { token } });
		socket.on("file:share-seen", (receipt: { shareId: string; seenAt: string }) => {
			seenReceiptTimes.current.set(receipt.shareId, receipt.seenAt);
			setShares((current) => current.map((share) => share._id === receipt.shareId ? { ...share, seenAt: receipt.seenAt } : share));
		});
		return () => { socket.disconnect(); };
	}, []);

	const orderFolders = user.role === "designer" ? orders.flatMap((order) => {
		const sourceFiles = (order.sourceFiles || [])
			.map((sourceFile) => ({ ...sourceFile, deliverables: (sourceFile.deliverables || []).filter((file) => !deletedFileIds.includes(file.fileKey)) }))
			.filter((sourceFile) => sourceFile.deliverables.length);
		const outputCount = sourceFiles.reduce((count, sourceFile) => count + (sourceFile.deliverables?.length || 0), 0);
		return outputCount ? [{ order, sourceFiles, outputCount }] : [];
	}) : [];
	const orderFileIds = new Set(orderFolders.flatMap(({ sourceFiles }) => sourceFiles.flatMap((sourceFile) => (sourceFile.deliverables || []).map((file) => file.fileKey))));
	const otherShares = shares.filter((share) => !orderFileIds.has(share.file._id));
	const sentFilesById = new Map<string, SentFile>();
	for (const { sourceFiles } of orderFolders) {
		for (const sourceFile of sourceFiles) {
			for (const file of sourceFile.deliverables || []) {
				sentFilesById.set(file.fileKey, { fileId: file.fileKey, filename: file.name });
			}
		}
	}
	for (const share of otherShares) {
		if (!sentFilesById.has(share.file._id)) {
			sentFilesById.set(share.file._id, { fileId: share.file._id, filename: share.file.originalName });
		}
	}
	const sentFiles = [...sentFilesById.values()];
	const selectedSentFiles = sentFiles.filter((file) => selectedFileIds.includes(file.fileId));
	const sharesByFile = new Map<string, ApiFileShare[]>();
	for (const share of shares) {
		const existing = sharesByFile.get(share.file._id) || [];
		existing.push(share);
		sharesByFile.set(share.file._id, existing);
	}

	function toggleSentFile(fileId: string) {
		setSelectedFileIds((current) => current.includes(fileId) ? current.filter((id) => id !== fileId) : [...current, fileId]);
	}

	async function downloadSelectedSentFiles() {
		if (!selectedSentFiles.length) return;
		setDownloadingFiles(true);
		setError("");
		try {
			const date = new Date().toISOString().slice(0, 10);
			await downloadFilesAsZip(selectedSentFiles, `sent-files-${date}.zip`);
		} catch (downloadError) {
			setError(downloadError instanceof Error ? downloadError.message : "Unable to download selected files.");
		} finally {
			setDownloadingFiles(false);
		}
	}

	async function deleteSentFiles(filesToDelete: SentFile[]) {
		if (!filesToDelete.length || !window.confirm(`Permanently delete ${filesToDelete.length} selected file${filesToDelete.length === 1 ? "" : "s"}? They will be removed for all recipients.`)) return;
		setError("");
		const deletedIds: string[] = [];
		const failures: string[] = [];
		for (const file of filesToDelete) {
			setDeletingFileId(file.fileId);
			try {
				await deleteFile(file.fileId);
				deletedIds.push(file.fileId);
			} catch (deleteError) {
				failures.push(`${file.filename}: ${deleteError instanceof Error ? deleteError.message : "Unable to delete file."}`);
			}
		}
		setDeletingFileId("");
		if (deletedIds.length) {
			setShares((current) => current.filter((share) => !deletedIds.includes(share.file._id)));
			setDeletedFileIds((current) => [...new Set([...current, ...deletedIds])]);
			setSelectedFileIds((current) => current.filter((fileId) => !deletedIds.includes(fileId)));
		}
		if (failures.length) setError(`Unable to delete ${failures.join("; ")}`);
	}

	return <><PageHeader eyebrow="File library" title="Sent files" description="Track each file you sent, who received it, and when it was viewed." />
		{error && <p className="form-error">{error}</p>}
		{sentFiles.length > 0 && <div className="file-bulk-actions">
			<label><input type="checkbox" checked={selectedSentFiles.length === sentFiles.length} onChange={(event) => setSelectedFileIds(event.target.checked ? sentFiles.map((file) => file.fileId) : [])} /> Select all sent files ({sentFiles.length})</label>
			<button className="text-button" type="button" disabled={!selectedSentFiles.length || downloadingFiles || Boolean(deletingFileId)} onClick={() => void downloadSelectedSentFiles()}>{downloadingFiles ? "Preparing ZIP..." : `Download selected (${selectedSentFiles.length})`}</button>
			<button className="text-button danger-text" type="button" disabled={!selectedSentFiles.length || downloadingFiles || Boolean(deletingFileId)} onClick={() => void deleteSentFiles(selectedSentFiles)}>{deletingFileId ? "Deleting..." : `Delete selected (${selectedSentFiles.length})`}</button>
		</div>}
		<section className="panel"><div className="panel-heading"><div><p className="eyebrow">Designer deliveries</p><h2>Sent by order</h2></div><span className="team-count">{orderFolders.reduce((count, folder) => count + folder.outputCount, 0)} files</span></div><div className="sender-folders">{orderFolders.length ? orderFolders.map(({ order, sourceFiles, outputCount }) => {
			const receivedSources = sourceFiles.length;
			const expectedSources = order.sourceFiles?.length || 0;
			return <details className="sender-folder order-delivery-folder" key={order.id}><summary><strong>{order.name}</strong><span>{order.priority} priority · {receivedSources}/{expectedSources} source files · {outputCount} outputs</span></summary><div className="order-delivery-contents">{sourceFiles.map((sourceFile) => <div className="order-delivery-source" key={sourceFile.fileKey}><strong>For {sourceFile.name}</strong><div className="file-list">{sourceFile.deliverables?.map((file) => {
				const sentShares = sharesByFile.get(file.fileKey) || [];
				const mimeType = sentShares[0]?.file.mimeType;
				return <div className="file-row" key={file.fileKey}><input type="checkbox" aria-label={`Select ${file.name}`} checked={selectedFileIds.includes(file.fileKey)} onChange={() => toggleSentFile(file.fileKey)} /><div className="file-icon">↑</div><div className="file-meta"><strong>{file.name}</strong><span>To {sentShares.length ? sentShares.map((share, index) => <span key={share._id}>{index > 0 ? ", " : ""}{share.sharedWith?.name || "Admin"} <ShareReadReceipt seenAt={share.seenAt} /></span>) : "admins"} · {order.id}</span></div><div className="file-actions"><FileImagePreview fileId={file.fileKey} name={file.name} mimeType={mimeType} /><button className="button button-secondary" type="button" disabled={Boolean(deletingFileId)} onClick={() => void downloadFile(file.fileKey, file.name)}>Download file</button><button className="text-button danger-text" type="button" disabled={Boolean(deletingFileId)} onClick={() => void deleteSentFiles([{ fileId: file.fileKey, filename: file.name }])}>{deletingFileId === file.fileKey ? "Deleting..." : "Delete file"}</button></div></div>;
			})}</div></div>)}</div></details>;
		}) : <div className="empty-state"><strong>No order files sent yet</strong><p>Files sent for review will appear here under their order and source file.</p></div>}</div></section>
		{otherShares.length > 0 && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Outgoing shares</p><h2>Other sent files</h2></div><span className="team-count">{otherShares.length} shares</span></div><div className="file-list">{otherShares.map((share) => <div className="file-row" key={share._id}><input type="checkbox" aria-label={`Select ${share.file.originalName} sent to ${share.sharedWith?.name || "Unknown user"}`} checked={selectedFileIds.includes(share.file._id)} onChange={() => toggleSentFile(share.file._id)} /><div className="file-icon">↑</div><div className="file-meta"><strong>{share.file.originalName}</strong><span>To {share.sharedWith?.name || "Unknown user"} <ShareReadReceipt seenAt={share.seenAt} /> · {new Date(share.createdAt).toLocaleDateString()}</span></div><div className="file-actions"><FileImagePreview fileId={share.file._id} name={share.file.originalName} mimeType={share.file.mimeType} /><button className="button button-secondary" type="button" disabled={Boolean(deletingFileId)} onClick={() => void downloadFile(share.file._id, share.file.originalName)}>Download file</button><button className="text-button danger-text" type="button" disabled={Boolean(deletingFileId)} onClick={() => void deleteSentFiles([{ fileId: share.file._id, filename: share.file.originalName }])}>{deletingFileId === share.file._id ? "Deleting..." : "Delete file"}</button></div></div>)}</div></section>}
	</>;
}
