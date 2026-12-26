import tls from "node:tls";

/**
 * Node.js knows only the certificates of the public internet. Servers of a company often have one
 * of its own, which is installed on its computers, where Git and browsers find it.
 */
export function trustCertificatesOfComputer(): void {
  const [known, installed] = [tls.getCACertificates("default"), tls.getCACertificates("system")];
  tls.setDefaultCACertificates([...known, ...installed]);
}
