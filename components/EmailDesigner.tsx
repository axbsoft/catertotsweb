import React, { useRef } from 'react';
import StudioEditor from '@grapesjs/studio-sdk/react';
import { tableComponent, lightGalleryComponent, swiperComponent, iconifyComponent, accordionComponent, flexComponent, layoutSidebarButtons, canvasGridMode, canvasFullSize, canvasEmptyState, rteProseMirror, listPagesComponent, fsLightboxComponent } from '@grapesjs/studio-sdk-plugins';
import '@grapesjs/studio-sdk/style';

// GrapesJS Studio SDK email builder. License key lives in env (domain-locked, so it's a
// client-side key — DEV_LICENSE_KEY works on localhost). Assets + projects use GrapesJS
// cloud storage, so uploaded images are hosted automatically (good for email).
const LICENSE = (import.meta as any).env?.VITE_GRAPESJS_LICENSE || 'DEV_LICENSE_KEY';

interface Props {
  projectId?: string;   // stable id so a design persists / re-opens
  identityId?: string;  // end-user id (the signed-in staff member)
  onUse: (html: string) => void;
  onClose: () => void;
}

const EmailDesigner: React.FC<Props> = ({ projectId = 'catertots-email', identityId = 'staff', onUse, onClose }) => {
  const editorRef = useRef<any>(null);

  const useDesign = () => {
    const ed = editorRef.current;
    if (!ed) { onClose(); return; }
    try {
      const html: string = ed.getHtml ? ed.getHtml() : '';
      const css: string = ed.getCss ? ed.getCss() : '';
      const full = /<html[\s>]/i.test(html)
        ? html
        : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${css ? `<style>${css}</style>` : ''}</head><body>${html}</body></html>`;
      onUse(full);
    } catch (e) {
      console.error('email export failed', e);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[200] bg-stone-900/60 flex flex-col">
      <div className="flex items-center justify-between px-4 py-2.5 bg-white border-b border-stone-200 shrink-0">
        <h3 className="font-black text-stone-800 flex items-center gap-2">🎨 Design your email</h3>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide bg-stone-100 text-stone-600 hover:bg-stone-200 transition-colors">Cancel</button>
          <button onClick={useDesign} className="px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide bg-brand-green text-white hover:bg-brand-greenDark transition-colors">Use this design ✓</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 bg-white">
        <StudioEditor
          style={{ height: '100%', width: '100%' }}
          options={{
            licenseKey: LICENSE,
            theme: 'light', // email canvas reads better light (don't inherit the app's dark mode)
            project: { type: 'email', id: projectId },
            identity: { id: identityId },
            assets: { storageType: 'cloud' },
            storage: { type: 'cloud', autosaveChanges: 100, autosaveIntervalMs: 10000 },
            plugins: [
              tableComponent.init({}),
              lightGalleryComponent.init({}),
              swiperComponent.init({}),
              iconifyComponent.init({}),
              accordionComponent.init({}),
              flexComponent.init({}),
              layoutSidebarButtons.init({}),
              canvasGridMode.init({}),
              canvasFullSize.init({}),
              canvasEmptyState.init({}),
              rteProseMirror.init({}),
              listPagesComponent.init({}),
              fsLightboxComponent.init({}),
            ],
          } as any}
          onEditor={(editor: any) => { editorRef.current = editor; }}
        />
      </div>
    </div>
  );
};

export default EmailDesigner;
