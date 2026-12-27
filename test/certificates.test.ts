import tls from "node:tls";
import { expect, onTestFinished, test, vi } from "vitest";
import { trustCertificatesOfComputer } from "../server/certificates.ts";

test("trusts the certificates that are installed on the computer", { tags: ["CONF-23"] }, () => {
  const before = tls.getCACertificates("default");
  onTestFinished(() => tls.setDefaultCACertificates(before));
  const [known, other] = tls.getCACertificates("bundled") as [string, string];
  tls.setDefaultCACertificates([known]);
  const { getCACertificates } = tls;
  vi.spyOn(tls, "getCACertificates").mockImplementation((type) =>
    type === "system" ? [known, other] : getCACertificates(type),
  );
  trustCertificatesOfComputer();
  // Node.js changes their order and where their lines end.
  const list = (certificates: string[]) => certificates.map((text) => text.replaceAll(/\s/g, "")).sort();
  expect(list(getCACertificates("default"))).toEqual(list([known, other]));
});
