#import <Foundation/Foundation.h>
#import <CommonCrypto/CommonDigest.h>
#import <math.h>

static inline NSString *ResumeKey(NSURL *url) {
    NSURLComponents *parts = [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO];
    parts.user = nil;
    parts.password = nil;
    NSData *data = [parts.string dataUsingEncoding:NSUTF8StringEncoding];
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
    return [@"mpv.position." stringByAppendingString:[[NSData dataWithBytes:digest length:sizeof(digest)] base64EncodedStringWithOptions:0]];
}

static inline NSString *PlaybackProgressKey(NSString *urlKey, id resumeID) {
    return [resumeID isKindOfClass:NSString.class] && [resumeID length]
        ? [@"mpv.content." stringByAppendingString:resumeID] : urlKey;
}

static inline NSDictionary *PlaybackProgress(id time, id updated) {
    if (![time isKindOfClass:NSNumber.class] || !isfinite([time doubleValue]) || [time doubleValue] < 0) return nil;
    BOOL dated = [updated isKindOfClass:NSNumber.class] && isfinite([updated doubleValue]) && [updated doubleValue] > 0;
    return @{@"time":time, @"updated":dated ? updated : @0};
}

static inline NSDictionary *ReadPlaybackProgress(NSUserDefaults *defaults, NSString *key) {
    id value = [defaults objectForKey:key];
    return [value isKindOfClass:NSDictionary.class]
        ? PlaybackProgress(value[@"time"], value[@"updated"]) : PlaybackProgress(value, nil);
}

static inline NSNumber *PreferredPlaybackPosition(NSDictionary *local, NSDictionary *entry) {
    NSDictionary *lampa = PlaybackProgress(entry[@"resume"], entry[@"resumeUpdated"]);
    if ([lampa[@"time"] doubleValue] == 0 && [lampa[@"updated"] doubleValue] == 0) lampa = nil;
    if (!local || [lampa[@"updated"] doubleValue] > [local[@"updated"] doubleValue]) return lampa[@"time"];
    return local[@"time"];
}

static inline void WritePlaybackProgress(NSUserDefaults *defaults, NSString *key, double time) {
    NSDictionary *progress = PlaybackProgress(@(time), @(NSDate.date.timeIntervalSince1970 * 1000));
    if (progress) [defaults setObject:progress forKey:key];
}
