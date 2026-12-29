import type { RecordProofResponse } from "./api";

export interface W3CVerifiableCredentialV2 {
  "@context": string[];
  type: string[];
  id: string;
  issuer: {
    id: string;
    name: string;
    designation?: string;
    department?: string;
    officeName?: string;
    officeAddress?: string;
    location?: string;
    keyId: string;
  };
  validFrom: string;
  credentialSubject: {
    id: string;
    recordId: string;
    department: string;
    origin: string;
    version: number;
    latestVersion: number;
    status: string;
    recordCommitSha256: string;
    piiUnlocked: boolean;
    fieldHashes: Record<string, string>;
    disclosedFields?: Record<string, string>;
    geoEvidenceSha256?: string | null;
  };
  proof: {
    type: string;
    cryptosuite: string;
    created: string;
    verificationMethod: string;
    proofPurpose: string;
    merkleLog: {
      standard: string;
      origin: string;
      leafIndex: number;
      leafHashHex: string;
      treeSize: number;
      rootHex: string;
      checkpointTimestamp: number;
      checkpointKeyId: string;
      checkpointSignatureHex: string;
      inclusionProof: string[];
    };
    smtFreshness: {
      smtRootHex: string;
      isLatestVersion: boolean;
      isNotRevoked: boolean;
    };
  };
}

function toIsoSeconds(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return new Date().toISOString();
  const ms = ts < 1e12 ? ts * 1000 : ts;
  return new Date(ms).toISOString();
}

/**
 * Package a verified SAKSHI record proof as a W3C Verifiable Credentials Data Model v2.0 JSON object.
 * Strictly NEVER includes plaintext citizen fields when `proof.pii_unlocked === false` or `proof.is_shredded === true`.
 */
export function buildW3CVerifiableCredential(
  proof: RecordProofResponse
): W3CVerifiableCredentialV2 {
  const authority = proof.issuer_authority;
  const issuerId = authority?.officer_id
    ? `urn:sakshi:issuer:${proof.origin}:${authority.officer_id}`
    : `urn:sakshi:issuer:${proof.origin}:${proof.dept}`;

  const includePlaintext =
    Boolean(proof.pii_unlocked) && !proof.is_shredded && proof.fields !== null;

  return {
    "@context": ["https://www.w3.org/ns/credentials/v2"],
    type: ["VerifiableCredential", "SakshiPublicRecordProof"],
    id: `urn:sakshi:record:${proof.origin}:${encodeURIComponent(proof.record_id)}:v${proof.version}`,
    issuer: {
      id: issuerId,
      name: authority?.officer_name || proof.dept,
      ...(authority?.designation ? { designation: authority.designation } : {}),
      ...(authority?.department_full_name
        ? { department: authority.department_full_name }
        : {}),
      ...(authority?.office_name ? { officeName: authority.office_name } : {}),
      ...(authority?.office_address ? { officeAddress: authority.office_address } : {}),
      ...(authority?.location ? { location: authority.location } : {}),
      keyId: proof.entry.kid,
    },
    validFrom: toIsoSeconds(proof.entry.at),
    credentialSubject: {
      id: `urn:sakshi:subject:${encodeURIComponent(proof.record_id)}`,
      recordId: proof.record_id,
      department: proof.dept,
      origin: proof.origin,
      version: proof.version,
      latestVersion: proof.latest_version,
      status: proof.status,
      recordCommitSha256: proof.entry.commit,
      piiUnlocked: includePlaintext,
      fieldHashes: proof.field_hashes ? { ...proof.field_hashes } : {},
      ...(includePlaintext && proof.fields
        ? { disclosedFields: { ...proof.fields } }
        : {}),
      ...(proof.geo_evidence?.sha256_hex
        ? { geoEvidenceSha256: proof.geo_evidence.sha256_hex }
        : {}),
    },
    proof: {
      type: "DataIntegrityProof",
      cryptosuite: "sakshi-rfc6962-ed25519-2026",
      created: toIsoSeconds(proof.checkpoint.ts),
      verificationMethod: `urn:sakshi:key:${proof.origin}:${proof.checkpoint.key_id}`,
      proofPurpose: "assertionMethod",
      merkleLog: {
        standard: "RFC 6962 / RFC 9162",
        origin: proof.origin,
        leafIndex: proof.leaf_index,
        leafHashHex: proof.leaf_hash_hex,
        treeSize: proof.checkpoint.size,
        rootHex: proof.checkpoint.root_hex,
        checkpointTimestamp: proof.checkpoint.ts,
        checkpointKeyId: proof.checkpoint.key_id,
        checkpointSignatureHex: proof.checkpoint.sig_hex,
        inclusionProof: [...proof.merkle_proof],
      },
      smtFreshness: {
        smtRootHex: proof.smt.smt_root_hex,
        isLatestVersion: proof.smt.is_latest_version,
        isNotRevoked: proof.smt.is_not_revoked,
      },
    },
  };
}

export function downloadW3CCredential(proof: RecordProofResponse): void {
  const vc = buildW3CVerifiableCredential(proof);
  const blob = new Blob([JSON.stringify(vc, null, 2)], {
    type: "application/vc+json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const safeId = proof.record_id.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const a = document.createElement("a");
  a.href = url;
  a.download = `sakshi-vc-v2-${safeId}-v${proof.version}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
