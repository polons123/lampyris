// The tvOS SDK omits the WebKit declarations used by the embedded Lampa page.
@protocol TVUserScript
- (instancetype)initWithSource:(NSString *)source injectionTime:(NSInteger)time forMainFrameOnly:(BOOL)mainOnly;
@end

@protocol TVContentController
- (void)addScriptMessageHandlerWithReply:(id)handler contentWorld:(id)world name:(NSString *)name;
- (void)removeAllUserScripts;
- (void)addUserScript:(id)script;
- (void)addScriptMessageHandler:(id)handler name:(NSString *)name;
@end

@protocol TVScriptMessage
@property (readonly) id<LampyrisFrame> frameInfo;
@property (readonly) id body;
@end

static NSArray *LampaKeys(void) {
    return @[@"lampac_unic_id", @"language", @"tmdb_lang", @"keyboard_type", @"player", @"player_torrent", @"player_iptv",
             @"lampyris_mpv_seek_step", @"lampyris_mpv_match_rate"];
}

@interface TVPreferences : NSObject
@property (nonatomic, copy) NSString *origin;
@property (nonatomic, copy) NSString *generation;
- (NSDictionary *)storedSettings;
- (BOOL)writeSettings:(NSDictionary *)settings;
@property (nonatomic, weak) UIViewController *presenter;
@end

@implementation TVPreferences
// tvOS permits local cache files. Atomic replacement keeps the previous complete
// snapshot if the application is terminated during a write.
- (NSURL *)settingsURL {
    NSString *name = [[self.origin dataUsingEncoding:NSUTF8StringEncoding] base64EncodedStringWithOptions:0];
    name = [name stringByReplacingOccurrencesOfString:@"/" withString:@"_"];
    NSURL *directory = [NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
    return [directory URLByAppendingPathComponent:[@"lampa-storage-" stringByAppendingString:name]];
}
- (NSDictionary *)storedSettings {
    return [NSDictionary dictionaryWithContentsOfURL:self.settingsURL];
}
- (BOOL)writeSettings:(NSDictionary *)settings {
    NSError *error = nil;
    NSData *data = [NSPropertyListSerialization dataWithPropertyList:settings format:NSPropertyListBinaryFormat_v1_0 options:0 error:&error];
    BOOL ok = data && [data writeToURL:self.settingsURL options:NSDataWritingAtomic | NSDataWritingFileProtectionCompleteUntilFirstUserAuthentication error:&error];
    if (!ok) NSLog(@"Lampa settings snapshot write failed (%@ %ld)", error.domain, (long)error.code);
    return ok;
}
- (void)userContentController:(id)controller didReceiveScriptMessage:(id<TVScriptMessage>)message
    replyHandler:(void (^)(id, NSString *))reply {
    UIViewController *presenter = self.presenter;
    if (!message.frameInfo.isMainFrame || ![Origin(message.frameInfo.request.URL) isEqual:self.origin] ||
        ![message.body isKindOfClass:NSString.class] || !presenter.view.window || presenter.presentedViewController) {
        reply(NSNull.null, nil);
        return;
    }
    UIAlertController *editor = [UIAlertController alertControllerWithTitle:Tr(@"Введите текст", @"Enter text")
        message:nil preferredStyle:UIAlertControllerStyleAlert];
    [editor addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.text = message.body;
        field.returnKeyType = UIReturnKeyDone;
    }];
    UITextField *field = editor.textFields.firstObject;
    [editor addAction:[UIAlertAction actionWithTitle:Tr(@"Готово", @"Done") style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *action) { reply(field.text ?: @"", nil); }]];
    [editor addAction:[UIAlertAction actionWithTitle:Tr(@"Отмена", @"Cancel") style:UIAlertActionStyleCancel
        handler:^(UIAlertAction *action) { reply(NSNull.null, nil); }]];
    [presenter presentViewController:editor animated:YES completion:^{ [field becomeFirstResponder]; }];
}
- (void)userContentController:(id)controller didReceiveScriptMessage:(id<TVScriptMessage>)message {
    NSString *origin = Origin(message.frameInfo.request.URL);
    if (!message.frameInfo.isMainFrame || ![origin isEqual:self.origin] || ![message.body isKindOfClass:NSDictionary.class]) return;
    if (![self.generation isEqual:message.body[@"generation"]]) return;
    NSDictionary *snapshot = message.body[@"snapshot"];
    if (![snapshot isKindOfClass:NSDictionary.class]) return;
    for (id value in snapshot.allValues) if (![value isKindOfClass:NSString.class]) return;
    if (![self writeSettings:snapshot]) return;
    NSMutableDictionary *values = [NSMutableDictionary new];
    for (NSString *key in LampaKeys()) {
        id value = snapshot[key];
        if ([value isKindOfClass:NSString.class] && [value length] <= 128) values[key] = value;
    }
    if (!values.count) return;
    NSString *key = [@"lampa.preferences." stringByAppendingString:origin];
    NSMutableDictionary *saved = [[NSUserDefaults.standardUserDefaults dictionaryForKey:key] mutableCopy] ?: [NSMutableDictionary new];
    [saved addEntriesFromDictionary:values];
    [NSUserDefaults.standardUserDefaults setObject:saved forKey:key];
}
@end

static NSMutableDictionary *TVKeychainQuery(NSString *account) {
    return [@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
              (__bridge id)kSecAttrService:@"LampyrisTV.Lampac", (__bridge id)kSecAttrAccount:account} mutableCopy];
}

static NSString *TVReadValue(NSString *account) {
    NSMutableDictionary *query = TVKeychainQuery(account);
    query[(__bridge id)kSecReturnData] = @YES;
    CFTypeRef data = NULL;
    if (SecItemCopyMatching((__bridge CFDictionaryRef)query, &data) != errSecSuccess) return nil;
    return [[NSString alloc] initWithData:CFBridgingRelease(data) encoding:NSUTF8StringEncoding];
}

static void TVSaveValue(NSString *account, NSString *value) {
    if (!value.length) return;
    NSMutableDictionary *query = TVKeychainQuery(account);
    NSDictionary *attrs = @{(__bridge id)kSecValueData:[value dataUsingEncoding:NSUTF8StringEncoding],
                            (__bridge id)kSecAttrAccessible:(__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly};
    if (SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)attrs) == errSecItemNotFound) {
        [query addEntriesFromDictionary:attrs];
        SecItemAdd((__bridge CFDictionaryRef)query, NULL);
    }
}
