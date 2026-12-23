"use client";

import { useEffect, useState } from "react";
import { bulkDeleteFiles, deleteReceivedShare, downloadFile, downloadFilesAsZip, listDesigners, listUsers, markReceivedSharesSeen, shareFileWithUser, type ApiFileShare, type ApiUser } from "@/components/api";
import { getFileUrl } from "@/components/file-store";
import { FileImagePreview } from "@/components/file-image-preview";
import { usePortal, type CompletedFile } from "@/components/portal-context";
import { LoadingIndicator, PageHeader } from "@/components/portal-ui";

function FileDownload({ fileKey, legacyUrl, name }: { fileKey?: string; legacyUrl?: string; name: string }) {
	const [url, setUrl] = useState(legacyUrl || "");
	const [downloadError, setDownloadError] = useState("");
	const [downloading, setDownloading] = useState(false);
	const isApiFile = Boolean(fileKey && /^[a-f\d]{24}$/i.test(fileKey));

	useEffect(() => {
		let objectUrl = "";
		if (fileKey && !isApiFile) getFileUrl(fileKey).then((resolvedUrl) => { objectUrl = resolvedUrl; if (resolvedUrl) setUrl(resolvedUrl); });
		return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
	}, [fileKey, isApiFile]);

	async function handleDownload() {
		if (!fileKey) return;
		setDownloading(true);
		setDownloadError("");
		try {
			await downloadFile(fileKey, name);
		} catch (error) {
			setDownloadError(error instanceof Error ? error.message : "Unable to download file.");
		} finally {
			setDownloading(false);
		}
	}

	return <div className="file-actions"><FileImagePreview fileId={isApiFile ? fileKey : undefined} name={name} legacyUrl={isApiFile ? undefined : url} />{isApiFile ? <button className="button button-secondary" type="button" disabled={downloading} onClick={() => void handleDownload()}>{downloading ? "Downloading..." : "Download file"}</button> : url ? <a className="button button-secondary" href={url} download={name}>Download</a> : <span className="muted">Preparing file...</span>}{downloadError && <span className="form-error" role="alert">{downloadError}</span>}</div>;
}

function ReceivedFileRow({ share, selected, onToggle, onDelete, deleting, fileSelected, onFileToggle, onDeleteFile, deletingFile }: { share: ApiFileShare; selected?: boolean; onToggle?: (shareId: string) => void; onDelete?: (shareId: string) => void; deleting?: boolean; fileSelected?: boolean; onFileToggle?: (fileId: string) => void; onDeleteFile?: (fileId: string) => void; deletingFile?: boolean }) {
	const canSelectFile = Boolean(onToggle || onFileToggle);
	const isSelected = onFileToggle ? Boolean(selected && fileSelected) : Boolean(selected);
	return <div className="file-row">{canSelectFile && <input type="checkbox" aria-label={`Select ${share.file.originalName}`} checked={isSelected} onChange={() => { onToggle?.(share._id); onFileToggle?.(share.file._id); }} />}<div className="file-meta"><strong>{share.file.originalName}</strong><span>From {share.sharedBy?.name || "Unknown sender"} · {share.file.widthInches && share.file.heightInches ? `${share.file.widthInches} × ${share.file.heightInches} in${share.file.resolutionDpi ? ` @ ${share.file.resolutionDpi} DPI` : ""} · ` : ""}{new Date(share.createdAt).toLocaleString()}</span></div><div className="file-actions"><FileDownload fileKey={share.file._id} name={share.file.originalName} />{onDelete && <button className="text-button danger-text" type="button" disabled={deleting} onClick={() => onDelete(share._id)}>{deleting ? "Removing..." : "Delete"}</button>}{onDeleteFile && <button className="text-button danger-text" type="button" disabled={deletingFile} onClick={() => onDeleteFile(share.file._id)}>{deletingFile ? "Deleting..." : "Delete file"}</button>}</div></div>;
}

export default function FilesPage() {
	const { user, files, receivedShares, refreshFiles, refreshReceivedShares, removeReceivedShare: removeReceivedShareFromState } = usePortal();
	const [designers, setDesigners] = useState<ApiUser[]>([]);
	const [customers, setCustomers] = useState<ApiUser[]>([]);
	// const [customers, setCustomers] = useState<ApiUser[]>([]);
	const [selectedDesigners, setSelectedDesigners] = useState<Record<string, string>>({});
	const [selectedCustomers, setSelectedCustomers] = useState<Record<string, string>>({});
	const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
	const [selectedReceivedShares, setSelectedReceivedShares] = useState<string[]>([]);
	const [deleteMessage, setDeleteMessage] = useState("");
	const [receivedDeleteMessage, setReceivedDeleteMessage] = useState("");
	const [deletingReceivedShare, setDeletingReceivedShare] = useState("");
	const [deletingFiles, setDeletingFiles] = useState(false);
	const [downloadMessage, setDownloadMessage] = useState("");
	const [downloadingFiles, setDownloadingFiles] = useState(false);
	const [sharingFile, setSharingFile] = useState("");
	const [shareMessages, setShareMessages] = useState<Record<string, string>>({});
	const [loadError, setLoadError] = useState("");
	const designerIds = new Set(designers.map((designer) => designer._id));
	const visibleReceivedShares = user.role === "admin"
		? receivedShares.filter((share) => share.sharedBy?._id && designerIds.has(share.sharedBy._id))
		: receivedShares;
	const sharedFileIds = new Set(visibleReceivedShares.map((share) => share.file._id));
	const designerUploads = user.role === "admin" ? files.filter((file) => file.ownerRole === "designer") : [];
	const receivedFiles = user.role === "admin"
		? designerUploads.filter((file) => !file.fileKey || !sharedFileIds.has(file.fileKey))
		: user.role === "customer" ? files : [];
	const uploadFolders: { ownerId?: string; name: string; files: CompletedFile[]; allFiles: CompletedFile[]; shares: ApiFileShare[] }[] = user.role === "admin"
		? designers.map((account) => ({
			ownerId: account._id,
			name: account.username || account.name,
			files: receivedFiles.filter((file) => file.ownerId === account._id),
			allFiles: designerUploads.filter((file) => file.ownerId === account._id),
			shares: visibleReceivedShares.filter((share) => share.sharedBy?._id === account._id)
		})).filter((folder) => folder.files.length || folder.shares.length)
		: [{ name: user.name, files: receivedFiles, allFiles: receivedFiles, shares: [] }];
	useEffect(() => {
		if (user.role === "admin") {
			void Promise.all([listDesigners(true), listUsers("user", true)])
				.then(([nextDesigners, nextCustomers]) => {
					setDesigners(nextDesigners);
					setCustomers(nextCustomers);
				})
				.catch((error) => setLoadError(error instanceof Error ? error.message : "Unable to load sharing recipients."));
		}
		void refreshFiles().catch((error) => setLoadError(error instanceof Error ? error.message : "Unable to refresh files."));
	}, [user.role, refreshFiles]);

	useEffect(() => {
		const designerIds = new Set(designers.map((designer) => designer._id));
		const sharesToMarkSeen = user.role === "admin"
			? receivedShares.filter((share) => share.sharedBy?._id && designerIds.has(share.sharedBy._id))
			: receivedShares;
		const unseenShareIds = sharesToMarkSeen.filter((share) => !share.seenAt).map((share) => share._id);
		if (!unseenShareIds.length) return;
		void markReceivedSharesSeen(unseenShareIds)
			.then(() => refreshReceivedShares())
			.catch((error) => setLoadError(error instanceof Error ? error.message : "Unable to mark received files as seen."));
	}, [designers, receivedShares, refreshReceivedShares, user.role]);

	async function deleteSelectedFiles(ownerId: string, ownerName: string, ownerFiles: CompletedFile[], fileIds: string[], deleteAll: boolean) {
		if (!ownerId) return;
		const deleteCount = deleteAll ? ownerFiles.length : fileIds.length;
		if (!deleteCount || !window.confirm(deleteAll ? `Delete all ${deleteCount} files belonging to ${ownerName}? This cannot be undone.` : `Delete ${deleteCount} selected file${deleteCount === 1 ? "" : "s"} belonging to ${ownerName}? This cannot be undone.`)) return;
		setDeletingFiles(true);
		setDeleteMessage("");
		try {
			const result = await bulkDeleteFiles(deleteAll ? { ownerId, deleteAll: true } : { ownerId, fileIds });
			setSelectedFiles([]);
			setSelectedReceivedShares([]);
			await Promise.all([refreshFiles(), refreshReceivedShares()]);
			setDeleteMessage(`${result.deletedCount} file${result.deletedCount === 1 ? "" : "s"} deleted${result.failedCount ? `; ${result.failedCount} could not be removed` : ""}.`);
		} catch (error) {
			setDeleteMessage(error instanceof Error ? error.message : "Unable to delete files.");
		} finally {
			setDeletingFiles(false);
		}
	}

	async function deleteAllUploadedFiles() {
		const foldersToDelete = uploadFolders.filter((folder) => folder.ownerId && folder.allFiles.length);
		const totalFiles = foldersToDelete.reduce((total, folder) => total + folder.allFiles.length, 0);
		if (!totalFiles || !window.confirm(`Delete all ${totalFiles} designer uploaded files across ${foldersToDelete.length} folders? This cannot be undone.`)) return;
		setDeletingFiles(true);
		setDeleteMessage("");
		try {
			const results = await Promise.allSettled(foldersToDelete.map((folder) => bulkDeleteFiles({ ownerId: folder.ownerId!, deleteAll: true })));
			setSelectedFiles([]);
			setSelectedReceivedShares([]);
			await Promise.all([refreshFiles(), refreshReceivedShares()]);
			const totals = results.reduce((summary, result, index) => {
				if (result.status === "fulfilled") {
					summary.deletedCount += result.value.deletedCount;
					summary.failedCount += result.value.failedCount;
				} else {
					summary.failedCount += foldersToDelete[index].files.length;
					summary.errors.push(result.reason instanceof Error ? result.reason.message : `Unable to delete files belonging to ${foldersToDelete[index].name}.`);
				}
				return summary;
			}, { deletedCount: 0, failedCount: 0, errors: [] as string[] });
			setDeleteMessage(`${totals.deletedCount} file${totals.deletedCount === 1 ? "" : "s"} deleted${totals.failedCount ? `; ${totals.failedCount} could not be removed` : ""}.${totals.errors.length ? ` ${totals.errors.join(" ")}` : ""}`);
		} catch (error) {
			setDeleteMessage(error instanceof Error ? error.message : "Unable to refresh files after deletion.");
		} finally {
			setDeletingFiles(false);
		}
	}

	async function downloadArchive(archiveFiles: { fileId: string; filename: string }[]) {
		const validFiles = archiveFiles.filter((file) => /^[a-f\d]{24}$/i.test(file.fileId));
		if (!validFiles.length) return;
		setDownloadingFiles(true);
		setDownloadMessage("");
		try {
			const date = new Date().toISOString().slice(0, 10);
			await downloadFilesAsZip(validFiles, `files-${date}.zip`);
			setDownloadMessage(`${validFiles.length} file${validFiles.length === 1 ? "" : "s"} added to the download.`);
		} catch (error) {
			setDownloadMessage(`Unable to download files: ${error instanceof Error ? error.message : "Unknown error"}`);
		} finally {
			setDownloadingFiles(false);
		}
	}

	function downloadUploadedFiles(fileIds: string[]) {
		const archiveFiles = files.flatMap((file) => file.fileKey && fileIds.includes(file.fileKey) ? [{ fileId: file.fileKey, filename: file.name }] : []);
		return downloadArchive(archiveFiles);
	}

	function downloadSharedFiles(shareIds: string[]) {
		const archiveFiles = visibleReceivedShares.flatMap((share) => shareIds.includes(share._id) ? [{ fileId: share.file._id, filename: share.file.originalName }] : []);
		return downloadArchive(archiveFiles);
	}

	function toggleReceivedShare(shareId: string) {
		setSelectedReceivedShares((current) => current.includes(shareId) ? current.filter((id) => id !== shareId) : [...current, shareId]);
	}

	function toggleFile(fileKey: string) {
		setSelectedFiles((current) => current.includes(fileKey) ? current.filter((id) => id !== fileKey) : [...current, fileKey]);
	}

	async function removeReceivedFile(shareId: string) {
		const share = visibleReceivedShares.find((item) => item._id === shareId);
		if (!share || !window.confirm(`Remove "${share.file.originalName}" from your received files?`)) return;
		setDeletingReceivedShare(shareId);
		setReceivedDeleteMessage("");
		try {
			await deleteReceivedShare(shareId);
			removeReceivedShareFromState(shareId);
			setSelectedReceivedShares((current) => current.filter((id) => id !== shareId));
			setReceivedDeleteMessage("File removed from your received list.");
		} catch (error) {
			setReceivedDeleteMessage(error instanceof Error ? error.message : "Unable to remove received file.");
		} finally {
			setDeletingReceivedShare("");
		}
	}

	async function sendToDesigner(event: React.FormEvent<HTMLFormElement>, fileKey: string) {
		event.preventDefault();
		const designerId = selectedDesigners[fileKey];
		if (!designerId) return;
		setSharingFile(fileKey);
		setShareMessages((current) => ({ ...current, [fileKey]: "" }));
		try {
			await shareFileWithUser(fileKey, designerId);
			const designerName = designers.find((designer) => designer._id === designerId)?.name || "designer";
			setShareMessages((current) => ({ ...current, [fileKey]: `Shared with ${designerName}.` }));
		} catch (error) {
			setShareMessages((current) => ({ ...current, [fileKey]: error instanceof Error ? error.message : "Unable to share file." }));
		} finally {
			setSharingFile("");
		}
	}

	async function sendToCustomer(event: React.FormEvent<HTMLFormElement>, fileKey: string) {
		event.preventDefault();
		const customerId = selectedCustomers[fileKey];
		if (!customerId) return;
		setSharingFile(fileKey);
		setShareMessages((current) => ({ ...current, [`customer:${fileKey}`]: "" }));
		try {
			await shareFileWithUser(fileKey, customerId);
			const customerName = customers.find((customer) => customer._id === customerId)?.name || "customer";
			setShareMessages((current) => ({ ...current, [`customer:${fileKey}`]: `Shared with ${customerName}.` }));
		} catch (error) {
			setShareMessages((current) => ({ ...current, [`customer:${fileKey}`]: error instanceof Error ? error.message : "Unable to share file with customer." }));
		} finally {
			setSharingFile("");
		}
	}

	function renderUploadedFile(file: CompletedFile) {
		const canDeleteFile = user.role === "admin" && Boolean(file.fileKey && file.ownerId);
		return <div className="file-row" key={file.fileKey || file.name}>
			{user.role === "admin" && file.fileKey && <input type="checkbox" aria-label={`Select ${file.name}`} checked={selectedFiles.includes(file.fileKey)} onChange={() => toggleFile(file.fileKey!)} />}
			<div className="file-meta">
				<strong>{file.name}</strong>
				<span>{user.role === "admin" ? `From ${file.ownerName || "Unknown sender"} · ` : ""}{file.format} · {new Date(file.date).toLocaleString()}</span>
			</div>
			{user.role === "admin" && file.fileKey && <>
				<form className="file-share-control" onSubmit={(event) => void sendToDesigner(event, file.fileKey!)}>
					<select aria-label={`Choose designer for ${file.name}`} required value={selectedDesigners[file.fileKey] || ""} onChange={(event) => setSelectedDesigners((current) => ({ ...current, [file.fileKey!]: event.target.value }))}>
						<option value="">Share with designer</option>
						{designers.map((designer) => <option key={designer._id} value={designer._id}>{designer.name}</option>)}
					</select>
					<button className="button button-primary" type="submit" disabled={sharingFile === file.fileKey || !designers.length}>{sharingFile === file.fileKey ? "Sharing..." : "Share"}</button>
					{shareMessages[file.fileKey] && <span className={shareMessages[file.fileKey].startsWith("Shared") ? "form-success" : "form-error"}>{shareMessages[file.fileKey]}</span>}
				</form>
				<form className="file-share-control" onSubmit={(event) => void sendToCustomer(event, file.fileKey!)}>
					<select aria-label={`Choose customer for ${file.name}`} required value={selectedCustomers[file.fileKey] || ""} onChange={(event) => setSelectedCustomers((current) => ({ ...current, [file.fileKey!]: event.target.value }))}>
						<option value="">Send to customer</option>
						{customers.map((customer) => <option key={customer._id} value={customer._id}>{customer.name}</option>)}
					</select>
					<button className="button button-primary" type="submit" disabled={sharingFile === file.fileKey || !customers.length}>{sharingFile === file.fileKey ? "Sharing..." : "Send"}</button>
					{shareMessages[`customer:${file.fileKey}`] && <span className={shareMessages[`customer:${file.fileKey}`].startsWith("Shared") ? "form-success" : "form-error"}>{shareMessages[`customer:${file.fileKey}`]}</span>}
				</form>
			</>}
			<FileDownload fileKey={file.fileKey} legacyUrl={file.fileUrl} name={file.name} />
			{canDeleteFile && <button className="text-button danger-text" type="button" disabled={deletingFiles} onClick={() => {
				if (file.fileKey && file.ownerId) void deleteSelectedFiles(file.ownerId, file.ownerName || "designer", [file], [file.fileKey], false);
			}}>{deletingFiles ? "Deleting..." : "Delete file"}</button>}
		</div>;
	}

	return <>
		<PageHeader eyebrow="File library" title="Received files" description="Browse shared files and uploads in one place." />
		{loadError && <p className="form-error">{loadError}</p>}
		<section className="panel">
			<div className="panel-heading">
				<div><p className="eyebrow">Your file library</p><h2>Received files</h2></div>
				<span className="team-count">{visibleReceivedShares.length + receivedFiles.length} files</span>
			</div>
			{deletingFiles && <LoadingIndicator label="Deleting selected files..." />}

			{user.role !== "admin" && visibleReceivedShares.length > 0 && <section className="received-file-group">
				<div className="received-file-group-heading"><h3>Shared with you</h3><span>{visibleReceivedShares.length}</span></div>
				<div className="file-bulk-actions">
					<label><input type="checkbox" checked={selectedReceivedShares.length === visibleReceivedShares.length} onChange={(event) => setSelectedReceivedShares(event.target.checked ? visibleReceivedShares.map((share) => share._id) : [])} /> Select all</label>
					<button className="text-button" type="button" disabled={!selectedReceivedShares.length || downloadingFiles} onClick={() => void downloadSharedFiles(selectedReceivedShares)}>{downloadingFiles ? "Preparing ZIP..." : `Download selected (${selectedReceivedShares.length})`}</button>
					<button className="text-button" type="button" disabled={downloadingFiles} onClick={() => void downloadSharedFiles(visibleReceivedShares.map((share) => share._id))}>{downloadingFiles ? "Preparing ZIP..." : "Download all"}</button>
				</div>
				<div className="file-list">{visibleReceivedShares.map((share) => <ReceivedFileRow
					key={share._id}
					share={share}
					selected={selectedReceivedShares.includes(share._id)}
					onToggle={toggleReceivedShare}
					onDelete={user.role === "designer" ? removeReceivedFile : undefined}
					deleting={deletingReceivedShare === share._id}
				/>)}</div>
				{receivedDeleteMessage && <p className={receivedDeleteMessage.startsWith("Unable") ? "form-error" : "form-success"} role="status">{receivedDeleteMessage}</p>}
			</section>}

			{(user.role === "admin" || user.role === "customer") && <section className="received-file-group">
				<div className="received-file-group-heading">
					<h3>{user.role === "admin" ? "Files sent by designers" : "Your uploads"}</h3>
					<span>{receivedFiles.length + (user.role === "admin" ? visibleReceivedShares.length : 0)}</span>
				</div>
				{user.role === "admin" && <div className="file-bulk-actions">
					<button className="text-button danger-text" type="button" disabled={!designerUploads.length || deletingFiles} onClick={() => void deleteAllUploadedFiles()}>
						{deletingFiles ? <><span className="loading-spinner" aria-hidden="true" />Deleting uploads...</> : `Delete all designer uploads (${designerUploads.length})`}
					</button>
				</div>}
				{deleteMessage && <p className={deleteMessage.includes("could not") || deleteMessage.includes("Unable") ? "form-error" : "form-success"} role="status">{deleteMessage}</p>}
				{uploadFolders.length ? uploadFolders.map((folder) => {
					const folderFileIds = folder.allFiles.flatMap((file) => file.fileKey ? [file.fileKey] : []);
					const selectedFolderFileIds = selectedFiles.filter((fileId) => folderFileIds.includes(fileId));
					return <details className="sender-folder received-upload-folder" key={folder.ownerId || folder.name} open>
						<summary><strong>{folder.name}</strong><span>{folder.files.length + folder.shares.length} {folder.files.length + folder.shares.length === 1 ? "file" : "files"}</span></summary>
						{user.role === "admin" && folder.ownerId && <div className="file-bulk-actions">
							{folder.shares.length > 0 && <>
								<label><input type="checkbox" checked={folder.shares.every((share) => selectedReceivedShares.includes(share._id) && selectedFiles.includes(share.file._id))} onChange={(event) => {
									const checked = event.target.checked;
									setSelectedReceivedShares((current) => checked ? [...new Set([...current, ...folder.shares.map((share) => share._id)])] : current.filter((shareId) => !folder.shares.some((share) => share._id === shareId)));
									setSelectedFiles((current) => checked ? [...new Set([...current, ...folder.shares.map((share) => share.file._id)])] : current.filter((fileId) => !folder.shares.some((share) => share.file._id === fileId)));
								}} /> Select designer shares</label>
								<button className="text-button" type="button" disabled={!folder.shares.some((share) => selectedReceivedShares.includes(share._id)) || downloadingFiles} onClick={() => void downloadSharedFiles(folder.shares.filter((share) => selectedReceivedShares.includes(share._id)).map((share) => share._id))}>Download selected shares</button>
								<button className="text-button" type="button" disabled={downloadingFiles} onClick={() => void downloadSharedFiles(folder.shares.map((share) => share._id))}>Download all shares</button>
							</>}
							<label><input type="checkbox" checked={Boolean(folder.allFiles.length) && selectedFolderFileIds.length === folder.allFiles.length} onChange={(event) => {
								const checked = event.target.checked;
								const fileIds = folder.allFiles.flatMap((file) => file.fileKey ? [file.fileKey] : []);
								const shareIds = folder.shares.filter((share) => fileIds.includes(share.file._id)).map((share) => share._id);
								setSelectedFiles((current) => checked ? [...new Set([...current, ...fileIds])] : current.filter((fileId) => !fileIds.includes(fileId)));
								setSelectedReceivedShares((current) => checked ? [...new Set([...current, ...shareIds])] : current.filter((shareId) => !shareIds.includes(shareId)));
							}} /> Select all</label>
							<button className="text-button" type="button" disabled={!selectedFolderFileIds.length || downloadingFiles} onClick={() => void downloadUploadedFiles(selectedFolderFileIds)}>{downloadingFiles ? "Preparing ZIP..." : `Download selected (${selectedFolderFileIds.length})`}</button>
							<button className="text-button" type="button" disabled={!folder.allFiles.length || downloadingFiles} onClick={() => void downloadUploadedFiles(folder.allFiles.flatMap((file) => file.fileKey ? [file.fileKey] : []))}>{downloadingFiles ? "Preparing ZIP..." : "Download all"}</button>
							<button className="text-button danger-text" type="button" disabled={!selectedFolderFileIds.length || deletingFiles} onClick={() => void deleteSelectedFiles(folder.ownerId!, folder.name, folder.allFiles, selectedFolderFileIds, false)}>{deletingFiles ? <><span className="loading-spinner" aria-hidden="true" />Deleting selected...</> : `Delete selected (${selectedFolderFileIds.length})`}</button>
							<button className="text-button danger-text" type="button" aria-label={`Delete all files in ${folder.name}'s folder`} disabled={!folder.allFiles.length || deletingFiles} onClick={() => void deleteSelectedFiles(folder.ownerId!, folder.name, folder.allFiles, [], true)}>{deletingFiles ? <><span className="loading-spinner" aria-hidden="true" />Deleting folder...</> : "Delete all files in this folder"}</button>
						</div>}
						{folder.shares.length > 0 && <div className="file-list">{folder.shares.map((share) => <ReceivedFileRow key={share._id} share={share} selected={selectedReceivedShares.includes(share._id)} onToggle={toggleReceivedShare} fileSelected={selectedFiles.includes(share.file._id)} onFileToggle={toggleFile} onDeleteFile={folder.ownerId ? (fileId) => void deleteSelectedFiles(folder.ownerId!, folder.name, folder.allFiles, [fileId], false) : undefined} deletingFile={deletingFiles} />)}</div>}
						<div className="file-list">{folder.files.map(renderUploadedFile)}</div>
					</details>;
				}) : <div className="empty-state"><strong>{user.role === "admin" ? "No designer files found" : "No uploads found"}</strong></div>}
			</section>}
			{receivedShares.length === 0 && receivedFiles.length === 0 && user.role === "designer" && <div className="empty-state"><strong>No received files yet</strong><p>Files shared with you will appear here.</p></div>}
		</section>
		{downloadMessage && <p className={downloadMessage.startsWith("Unable") ? "form-error" : "form-success"} role="status">{downloadMessage}</p>}
	</>;
}