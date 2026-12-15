import { EventEmitter } from "node:events";
import type { DocumentProgressEvent } from "@notearena/shared";

class DocumentProgressHub extends EventEmitter {
  private readonly latestByDoc = new Map<string, DocumentProgressEvent>();

  publish(event: DocumentProgressEvent): void {
    this.latestByDoc.set(event.documentId, event);
    this.emit(`doc:${event.documentId}`, event);
  }

  getLatest(documentId: string): DocumentProgressEvent | undefined {
    return this.latestByDoc.get(documentId);
  }

  subscribe(
    documentId: string,
    listener: (event: DocumentProgressEvent) => void,
  ): () => void {
    const channel = `doc:${documentId}`;
    this.on(channel, listener);
    return () => {
      this.off(channel, listener);
    };
  }
}

export const progressHub = new DocumentProgressHub();
