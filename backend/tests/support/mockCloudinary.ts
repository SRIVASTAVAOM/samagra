/**
 * File storage stand-in for tests. The app stores files on Cloudinary and refuses uploads when it
 * is not configured; tests replace the Cloudinary calls so the app's own rules (who may upload,
 * what is saved) are tested without sending files over the internet.
 */
import { CloudinaryService } from '../../src/services/cloudinary.service';

export const FAKE_CDN = 'https://res.cloudinary.test';

export function mockCloudinary() {
  jest.spyOn(CloudinaryService, 'isConfigured').mockReturnValue(true);
  jest.spyOn(CloudinaryService, 'generatePresignedUploadUrl').mockImplementation(async (fileKey: string, _type: string, expiresInSeconds = 300) => ({
    uploadUrl: 'https://api.cloudinary.test/v1_1/test/auto/upload',
    fileKey, expiresInSeconds, storageProvider: 'cloudinary' as const,
    cloudinaryParams: { cloudName: 'test', apiKey: 'key', timestamp: 1, signature: 'sig', folder: 'school_erp', publicId: fileKey },
  }));
  jest.spyOn(CloudinaryService, 'generatePresignedDownloadUrl').mockImplementation(async (fileKey: string) => ({
    downloadUrl: fileKey.startsWith('http') ? fileKey : `${FAKE_CDN}/${fileKey}`, isMock: false,
  }));
  jest.spyOn(CloudinaryService, 'uploadBuffer').mockImplementation(async (_b: Buffer, fileKey: string) => ({
    url: `${FAKE_CDN}/school_erp/${fileKey}`, publicId: `school_erp/${fileKey}`,
  }));
  jest.spyOn(CloudinaryService, 'uploadPhoto').mockImplementation((async () => ({ url: `${FAKE_CDN}/photo.jpg`, publicId: 'photo' })) as never);
  jest.spyOn(CloudinaryService, 'deletePhoto').mockResolvedValue(true);
}
