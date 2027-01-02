import assert from "node:assert/strict";
import test from "node:test";
import { artifactContent, readArtifact, artifactFormat } from "../src/lib/artifact.ts";

test("artifact imports retain literal source including embedded fences and closing tags", () => {
    const source = "# Title\r\n```mermaid\nflowchart LR\nA-->B\n```\n</script>\n";
    for (const format of ["md", "html", "svg", "jsx", "tsx"]) {
        assert.deepEqual(readArtifact(artifactContent(format, source)), { format, source });
    }
    assert.equal(artifactFormat("A.MARKDOWN"), "md");
    assert.equal(artifactFormat("A.md.exe"), null);
    assert.equal(artifactFormat("no-extension"), null);
});
