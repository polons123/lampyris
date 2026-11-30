#import <UIKit/UIKit.h>
#import <dlfcn.h>
@import Security;
#import "MPVPlayer.h"

static NSString *const ServerKey = @"LampyrisServerURL";
static NSString *const WebKitPath = @"/System/Library/Frameworks/WebKit.framework/WebKit";

// WebKit доступен во время выполнения, хотя tvOS SDK не предоставляет его заголовки.
@protocol LampyrisContentWorld
+ (id)pageWorld;
@end

@protocol LampyrisWebView
- (instancetype)initWithFrame:(CGRect)frame configuration:(id)configuration;
@property (nonatomic, weak) id navigationDelegate;
@property (nonatomic, weak) id UIDelegate;
@property (nonatomic, copy) NSString *customUserAgent;
@property (nonatomic, readonly) NSURL *URL;
@property (nonatomic, readonly) UIScrollView *scrollView;
- (id)loadRequest:(NSURLRequest *)request;
- (void)callAsyncJavaScript:(NSString *)script arguments:(NSDictionary *)args inFrame:(id)frame inContentWorld:(id)world completionHandler:(void (^)(id, NSError *))handler;
- (void)evaluateJavaScript:(NSString *)source completionHandler:(void (^)(id, NSError *))completionHandler;
@end

@protocol LampyrisNavigationAction
@property (nonatomic, readonly) NSURLRequest *request;
@property (nonatomic, readonly) id targetFrame;
@property (nonatomic, readonly) id sourceFrame;
@end

@protocol LampyrisFrame
@property (nonatomic, readonly, getter=isMainFrame) BOOL mainFrame;
@property (nonatomic, readonly) NSURLRequest *request;
@end

typedef NS_ENUM(NSInteger, LampyrisNavigationPolicy) {
    LampyrisCancel = 0,
    LampyrisAllow = 1
};

static NSString *Tr(NSString *ru, NSString *en) {
    NSString *language = NSLocale.preferredLanguages.firstObject.lowercaseString;
    return [language hasPrefix:@"ru"] ? ru : en;
}

#import "InfuseURL.h"
#import "LampaPreferences.h"

// Keep the physical clickpad focused in UIKit while Lampa manages its own DOM focus.
@interface TVRemoteSurface : UIView
@end
@implementation TVRemoteSurface
- (BOOL)canBecomeFocused { return YES; }
@end

@interface TVController : UIViewController
@property (nonatomic, strong) UIView<LampyrisWebView> *web;
@property (nonatomic, strong) NSURL *server;
@property (nonatomic, strong) TVRemoteSurface *remoteSurface;
@property (nonatomic, copy) NSString *remoteScript;
@property (nonatomic) BOOL choosingPlayer;
@property (nonatomic) NSTimeInterval lastWebRecovery;
@property (nonatomic, strong) TVPreferences *preferences;
@property (nonatomic, strong) id<TVContentController> contentController;
@property (nonatomic, copy) NSDictionary *infuseItems;
- (BOOL)handleCallback:(NSURL *)url;
@end

@implementation TVController

- (void)viewDidLoad {
    [super viewDidLoad];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(refreshLampac:)
        name:UIApplicationWillEnterForegroundNotification object:nil];
    self.view.backgroundColor = UIColor.blackColor;
    NSString *path = [NSBundle.mainBundle pathForResource:@"Remote" ofType:@"js"];
    self.remoteScript = path ? [NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:NULL] : nil;
    if (!dlopen(WebKitPath.fileSystemRepresentation, RTLD_NOW | RTLD_LOCAL)) {
        dlopen("/System/Library/PrivateFrameworks/WebKit.framework/WebKit", RTLD_NOW | RTLD_LOCAL);
    }
    Class webClass = NSClassFromString(@"WKWebView");
    Class configClass = NSClassFromString(@"WKWebViewConfiguration");

    self.preferences = [TVPreferences new];
    self.preferences.presenter = self;
    if (webClass && configClass) {
        NSObject *configuration = [configClass new];
        id<TVContentController> content = [configuration valueForKey:@"userContentController"];
        Class<LampyrisContentWorld> world = NSClassFromString(@"WKContentWorld");
        [content addScriptMessageHandlerWithReply:self.preferences contentWorld:[world pageWorld] name:@"lampyrisSearch"];
        [content addScriptMessageHandler:self.preferences name:@"lampyrisPreferences"];
        self.contentController = content;
        UIView<LampyrisWebView> *web = [webClass alloc];
        self.web = [web initWithFrame:self.view.bounds configuration:configuration];
        self.web.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        self.web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
        self.web.navigationDelegate = self;
        self.web.UIDelegate = self;
        self.web.customUserAgent = @"Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15 LampyrisTV";
        [self.view addSubview:self.web];
    }
    [self installRemoteButtons];
    NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
    NSString *saved = [defaults persistentDomainForName:NSBundle.mainBundle.bundleIdentifier][ServerKey] ?: [defaults stringForKey:ServerKey];
    if (HTTPURL(saved)) TVSaveValue(ServerKey, saved);
    self.server = HTTPURL(saved) ?: HTTPURL(TVReadValue(ServerKey)) ?: [NSURL URLWithString:@"https://yumata.github.io/lampa/"];
    [self loadServer];
}

- (void)installRemoteButtons {
    self.remoteSurface = [[TVRemoteSurface alloc] initWithFrame:self.view.bounds];
    self.remoteSurface.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [self.view addSubview:self.remoteSurface];
    for (NSNumber *direction in @[@(UISwipeGestureRecognizerDirectionLeft), @(UISwipeGestureRecognizerDirectionRight),
                                  @(UISwipeGestureRecognizerDirectionUp), @(UISwipeGestureRecognizerDirectionDown)]) {
        UISwipeGestureRecognizer *swipe = [[UISwipeGestureRecognizer alloc] initWithTarget:self action:@selector(remoteSwiped:)];
        swipe.direction = direction.unsignedIntegerValue;
        swipe.allowedTouchTypes = @[@(UITouchTypeIndirect)];
        [self.remoteSurface addGestureRecognizer:swipe];
    }
    NSArray<NSNumber *> *pressTypes = @[
        @(UIPressTypeUpArrow), @(UIPressTypeDownArrow), @(UIPressTypeLeftArrow),
        @(UIPressTypeRightArrow), @(UIPressTypeSelect), @(UIPressTypeMenu), @(UIPressTypePlayPause)
    ];
    for (NSNumber *pressType in pressTypes) {
        UITapGestureRecognizer *tap = [[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(remoteTapped:)];
        tap.allowedPressTypes = @[pressType];
        tap.allowedTouchTypes = @[];
        [self.remoteSurface addGestureRecognizer:tap];
    }
}

- (NSArray<id<UIFocusEnvironment>> *)preferredFocusEnvironments {
    return self.remoteSurface ? @[self.remoteSurface] : super.preferredFocusEnvironments;
}

- (void)remoteSwiped:(UISwipeGestureRecognizer *)swipe {
    switch (swipe.direction) {
        case UISwipeGestureRecognizerDirectionLeft: [self remotePressed:UIPressTypeLeftArrow]; break;
        case UISwipeGestureRecognizerDirectionRight: [self remotePressed:UIPressTypeRightArrow]; break;
        case UISwipeGestureRecognizerDirectionUp: [self remotePressed:UIPressTypeUpArrow]; break;
        case UISwipeGestureRecognizerDirectionDown: [self remotePressed:UIPressTypeDownArrow]; break;
        default: break;
    }
}

- (void)remoteTapped:(UITapGestureRecognizer *)tap {
    [self remotePressed:(UIPressType)tap.allowedPressTypes.firstObject.integerValue];
}

- (void)viewDidAppear:(BOOL)animated {
    [super viewDidAppear:animated];
    if (!self.web) [self showMessage:Tr(@"WebKit недоступен на этой версии tvOS.",
                                       @"WebKit is unavailable on this version of tvOS.")];
}

- (NSString *)backupKey {
    return [@"lampa.backup." stringByAppendingString:Origin(self.server)];
}

- (void)saveBackup:(NSDictionary *)values {
    if (!values.count) return;
    [NSUserDefaults.standardUserDefaults setObject:@{@"settings":values, @"date":[NSDate date]} forKey:self.backupKey];
}

- (void)captureBackup:(BOOL)notify {
    NSURL *server = self.server;
    Class<LampyrisContentWorld> world = NSClassFromString(@"WKContentWorld");
    NSString *script = @"if(location.origin!==new URL(url).origin)return null;"
        "return Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]).filter(([k,v])=>v!==null && v.length<=128));";
    [self.web callAsyncJavaScript:script arguments:@{@"url":server.absoluteString, @"keys":LampaKeys()} inFrame:nil
        inContentWorld:[world pageWorld] completionHandler:^(id values, NSError *error) {
            if (![server isEqual:self.server]) return;
            BOOL ok = !error && [values isKindOfClass:NSDictionary.class] && [values count]>0;
            if (ok) [self saveBackup:values];
            if (notify) [self showMessage:ok ? Tr(@"Настройки сохранены на Apple TV.", @"Settings saved on Apple TV.")
                : Tr(@"Пока нет настроек для сохранения.", @"No settings available to save.")];
        }];
}

- (void)addRestoreAction:(UIAlertController *)alert dismissPrompt:(void (^)(void))dismissPrompt {
    NSDictionary *backup = [NSUserDefaults.standardUserDefaults dictionaryForKey:self.backupKey];
    NSDictionary *values = backup[@"settings"];
    if (!values.count) return;
    NSDate *date = backup[@"date"];
    NSString *stamp = [NSDateFormatter localizedStringFromDate:date dateStyle:NSDateFormatterShortStyle timeStyle:NSDateFormatterShortStyle];
    NSString *title = [NSString stringWithFormat:@"%@ · %@", Tr(@"Восстановить настройки", @"Restore settings"), stamp];
    NSURL *server = self.server;
    [alert addAction:[UIAlertAction actionWithTitle:title style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        if (dismissPrompt) dismissPrompt();
        NSString *script = @"if(location.origin!==new URL(url).origin)return false;"
            "const old=new Map();try{for(const [k,v] of Object.entries(values)){old.set(k,localStorage.getItem(k));localStorage.setItem(k,v)}return true}"
            "catch(e){for(const [k,v] of old){if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}return false}";
        Class<LampyrisContentWorld> world = NSClassFromString(@"WKContentWorld");
        [self.web callAsyncJavaScript:script arguments:@{@"url":server.absoluteString, @"values":values} inFrame:nil inContentWorld:[world pageWorld]
            completionHandler:^(id restored, NSError *error) {
                if (![self.server isEqual:server]) return;
                if (!error && [restored isEqual:@YES]) {
                    [NSUserDefaults.standardUserDefaults setObject:values forKey:[@"lampa.preferences." stringByAppendingString:Origin(server)]];
                    NSMutableDictionary *full = [self.preferences.storedSettings mutableCopy] ?: [NSMutableDictionary new];
                    [full addEntriesFromDictionary:values];
                    [self.preferences writeSettings:full];
                    [self loadServer];
                } else [self showMessage:Tr(@"Не удалось восстановить настройки.", @"Could not restore settings.")];
            }];
    }]];
}

- (void)loadServer {
    self.preferences.origin = Origin(self.server);
    NSString *key = [@"lampa.preferences." stringByAppendingString:self.preferences.origin];
    NSDictionary *latest = [NSUserDefaults.standardUserDefaults dictionaryForKey:key];
    NSDictionary *backup = [NSUserDefaults.standardUserDefaults dictionaryForKey:self.backupKey];
    NSMutableDictionary *saved = [backup[@"settings"] mutableCopy] ?: [NSMutableDictionary new];
    if (latest) [saved addEntriesFromDictionary:latest];
    if (saved.count && ![NSUserDefaults.standardUserDefaults objectForKey:self.backupKey]) [self saveBackup:saved];
    NSDictionary *full = self.preferences.storedSettings;
    NSLog(@"Lampa settings startup: %lu mirrored keys, %lu legacy keys", (unsigned long)full.count, (unsigned long)saved.count);
    self.preferences.generation = NSUUID.UUID.UUIDString;
    NSData *json = [NSJSONSerialization dataWithJSONObject:@[self.server.absoluteString, self.preferences.generation, full ?: saved] options:0 error:nil];
    NSString *arguments = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
    NSURL *mirrorURL = [NSBundle.mainBundle URLForResource:@"StorageMirror" withExtension:@"js"];
    NSString *mirror = [NSString stringWithContentsOfURL:mirrorURL encoding:NSUTF8StringEncoding error:nil];
    NSString *script = [NSString stringWithFormat:@"%@(...%@);", mirror, arguments];
    [self.contentController removeAllUserScripts];
    id<TVUserScript> userScript = [NSClassFromString(@"WKUserScript") alloc];
    [self.contentController addUserScript:[userScript initWithSource:script injectionTime:0 forMainFrameOnly:YES]];
    [self.web loadRequest:[NSURLRequest requestWithURL:self.server]];
}

- (void)showMessage:(NSString *)message {
    if (self.presentedViewController || !self.view.window) return;
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Lampyris TV"
                                                                    message:message
                                                             preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:alert animated:YES completion:nil];
}

- (void)showServerSettings {
    if (self.presentedViewController) return;
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:Tr(@"Адрес Lampa", @"Lampa address")
                                                                    message:Tr(@"Нажмите OK на поле. Введите новый URL с https:// или http:// и выберите «Готово».",
                                                                               @"Select the field, enter a new URL starting with https:// or http://, then choose Done.")
                                                             preferredStyle:UIAlertControllerStyleAlert];
    [alert addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder = @"https://";
        field.text = self.server.absoluteString;
        field.keyboardType = UIKeyboardTypeASCIICapable;
        field.autocorrectionType = UITextAutocorrectionTypeNo;
        field.autocapitalizationType = UITextAutocapitalizationTypeNone;
        field.clearButtonMode = UITextFieldViewModeWhileEditing;
        field.returnKeyType = UIReturnKeyDone;
    }];
    __weak TVController *controller = self;
    UITextField *addressField = alert.textFields.firstObject;
    [alert addAction:[UIAlertAction actionWithTitle:Tr(@"Открыть", @"Open") style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        TVController *owner = controller;
        NSURL *url = HTTPURL(addressField.text);
        if (url) {
            owner.server = url;
            [NSUserDefaults.standardUserDefaults setObject:url.absoluteString forKey:ServerKey];
            TVSaveValue(ServerKey, url.absoluteString);
            [owner loadServer];
        } else {
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                [owner showMessage:Tr(@"Проверьте адрес сервера.", @"Check the server address.")];
            });
        }
    }]];
    [alert addAction:[UIAlertAction actionWithTitle:Tr(@"Сохранить настройки", @"Save settings") style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        [self captureBackup:YES];
    }]];
    [self addRestoreAction:alert dismissPrompt:nil];
    [alert addAction:[UIAlertAction actionWithTitle:Tr(@"Отмена", @"Cancel") style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:alert animated:YES completion:nil];
}

// WebKit resumes the requesting document only after the native dialog is dismissed.
- (void)webView:(id)webView runJavaScriptTextInputPanelWithPrompt:(NSString *)prompt
    defaultText:(NSString *)defaultText initiatedByFrame:(id<LampyrisFrame>)frame
    completionHandler:(void (^)(NSString *))reply {
    if ([prompt isEqual:@"lampyris:server"] && frame.isMainFrame &&
        [Origin(self.server) isEqual:Origin(frame.request.URL)]) {
        reply(nil);
        dispatch_async(dispatch_get_main_queue(), ^{ [self showServerSettings]; });
        return;
    }
    BOOL passwordPrompt = [prompt isEqualToString:@"lampyris:password"];
    BOOL textPrompt = [prompt isEqualToString:@"lampyris:text"];
    if ((!passwordPrompt && !textPrompt) || !frame.isMainFrame ||
        ![Origin(self.server) isEqualToString:Origin(frame.request.URL)] ||
        self.presentedViewController || !self.view.window) {
        reply(nil);
        return;
    }
    if (textPrompt) {
        NSData *data = [defaultText dataUsingEncoding:NSUTF8StringEncoding];
        id params = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        if (![params isKindOfClass:NSDictionary.class]) { reply(nil); return; }
        NSString *title = [params[@"title"] isKindOfClass:NSString.class] ? params[@"title"] : nil;
        UIAlertController *editor = [UIAlertController alertControllerWithTitle:title.length ? title : Tr(@"Ввод текста", @"Text input")
            message:nil preferredStyle:UIAlertControllerStyleAlert];
        [editor addTextFieldWithConfigurationHandler:^(UITextField *field) {
            field.text = [params[@"value"] isKindOfClass:NSString.class] ? params[@"value"] : @"";
            field.returnKeyType = UIReturnKeyDone;
        }];
        UITextField *field = editor.textFields.firstObject;
        [editor addAction:[UIAlertAction actionWithTitle:Tr(@"Готово", @"Done") style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *action){ reply(field.text ?: @""); }]];
        [editor addAction:[UIAlertAction actionWithTitle:Tr(@"Отмена", @"Cancel") style:UIAlertActionStyleCancel
            handler:^(UIAlertAction *action){ reply(nil); }]];
        [self presentViewController:editor animated:YES completion:^{ [field becomeFirstResponder]; }];
        return;
    }
    NSString *account = [@"password." stringByAppendingString:Origin(self.server)];
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:Tr(@"Пароль", @"Password")
        message:self.server.host preferredStyle:UIAlertControllerStyleAlert];
    [alert addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder = Tr(@"Введите пароль", @"Enter password");
        field.secureTextEntry = YES;
        field.text = TVReadValue(account);
        field.textContentType = UITextContentTypePassword;
        field.autocapitalizationType = UITextAutocapitalizationTypeNone;
        field.autocorrectionType = UITextAutocorrectionTypeNo;
        field.returnKeyType = UIReturnKeyDone;
    }];
    UITextField *field = alert.textFields.firstObject;
    [alert addAction:[UIAlertAction actionWithTitle:Tr(@"Войти", @"Sign in")
        style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            NSString *password = field.text;
            field.text = nil;
            TVSaveValue(account, password);
            reply(password.length ? password : nil);
        }]];
    [self addRestoreAction:alert dismissPrompt:^{ field.text = nil; reply(nil); }];
    [alert addAction:[UIAlertAction actionWithTitle:Tr(@"Отмена", @"Cancel")
        style:UIAlertActionStyleCancel handler:^(UIAlertAction *action) {
            field.text = nil;
            reply(nil);
        }]];
    [self presentViewController:alert animated:YES completion:^{
        [field becomeFirstResponder];
    }];
}

- (void)remotePressed:(UIPressType)type {
    if (self.presentedViewController) return;
    NSInteger keyCode;
    switch (type) {
        case UIPressTypeSelect: keyCode = 13; break;
        case UIPressTypeMenu: keyCode = 27; break;
        case UIPressTypeLeftArrow: keyCode = 37; break;
        case UIPressTypeUpArrow: keyCode = 38; break;
        case UIPressTypeRightArrow: keyCode = 39; break;
        case UIPressTypeDownArrow: keyCode = 40; break;
        case UIPressTypePlayPause: [self showServerSettings]; return;
        default: return;
    }
    NSString *script = [NSString stringWithFormat:@"window.lampyrisTVKey && window.lampyrisTVKey(%ld)", (long)keyCode];
    [self.web evaluateJavaScript:script completionHandler:nil];
}

- (void)openVideo:(NSURL *)url {
    NSString *scheme = url.scheme.lowercaseString;
    NSURL *video = nil;
    if ([scheme isEqualToString:@"lampa"] && [url.host.lowercaseString isEqualToString:@"video"]) {
        video = HTTPURL(QueryValue(url, @"src"));
    } else if ([scheme isEqualToString:@"infuse"] &&
               [url.host.lowercaseString isEqualToString:@"x-callback-url"] && (IsInfuseAction(url, @"/play") || IsInfuseAction(url, @"/save"))) {
        video = HTTPURL(QueryValue(url, @"url"));
    }
    if (!video || self.choosingPlayer || self.presentedViewController) return;
    self.choosingPlayer = YES;
    BOOL infuse = [scheme isEqualToString:@"infuse"];
    NSMutableArray *arguments = [NSMutableArray arrayWithObject:video.absoluteString];
    for (NSString *name in @[@"playlist", @"segments"]) {
        NSData *data = [QueryValue(url, name) dataUsingEncoding:NSUTF8StringEncoding];
        id value = data.length ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        [arguments addObject:value ?: NSNull.null];
    }
    NSString *session = NSUUID.UUID.UUIDString;
    NSMutableArray *addresses = [NSMutableArray array];
    if (infuse && !PrepareInfuse(url, session, nil, nil, addresses)) {
        self.choosingPlayer = NO;
        return;
    }
    [arguments addObject:addresses];
    NSString *script = infuse ? @"return JSON.stringify(window.lampyrisInfuseItems?.(...args))"
        : @"return JSON.stringify(await window.lampyrisMPVItems?.(...args))";
    Class<LampyrisContentWorld> world = NSClassFromString(@"WKContentWorld");
    [self.web callAsyncJavaScript:script arguments:@{@"args":arguments} inFrame:nil inContentWorld:[world pageWorld] completionHandler:^(id credentials, NSError *error) {
        self.choosingPlayer = NO;
        if (self.presentedViewController || ![Origin(self.server) isEqual:Origin(self.web.URL)]) return;
        if (!error && credentials) [self captureBackup:NO];
        NSData *payload = [credentials isKindOfClass:NSString.class] ? [credentials dataUsingEncoding:NSUTF8StringEncoding] : nil;
        id decoded = payload ? [NSJSONSerialization JSONObjectWithData:payload options:0 error:nil] : nil;
        if (infuse) {
            NSDictionary *metadata = [decoded isKindOfClass:NSDictionary.class] ? decoded : @{};
            NSMutableDictionary *receipts = [NSMutableDictionary dictionary];
            NSURL *launch = PrepareInfuse(url, session, metadata, receipts, nil);
            if (!launch) return;
            NSMutableDictionary *items = [NSMutableDictionary dictionary];
            for (NSString *address in addresses) {
                NSDictionary *item = metadata[address];
                if (item) items[ResumeKey(HTTPURL(address))] = item;
            }
            self.infuseItems = items;
            [NSUserDefaults.standardUserDefaults setObject:@{@"id":session, @"items":receipts} forKey:@"infuse.launch"];
            NSLog(@"Lampyris Infuse launch (%lu streams), filename=%@", (unsigned long)addresses.count, QueryValue(launch, @"filename"));
            [self launchInfuseStream:launch];
        } else {
            NSMutableArray *items = [NSMutableArray array];
            if ([decoded isKindOfClass:NSArray.class]) {
                for (id entry in decoded) {
                    if (![entry isKindOfClass:NSDictionary.class] || ![entry[@"url"] isKindOfClass:NSString.class]) continue;
                    NSURL *source = HTTPURL(entry[@"url"]);
                    if (!source) continue;
                    [items addObject:@{@"url": AuthenticatedStream(source, entry[@"credentials"]),
                        @"artwork": HTTPURL([entry[@"artwork"] isKindOfClass:NSString.class] ? entry[@"artwork"] : nil) ?: NSNull.null,
                        @"coverTitle": [entry[@"coverTitle"] isKindOfClass:NSString.class] ? entry[@"coverTitle"] : @"",
                        @"selected": @([entry[@"selected"] isEqual:@YES]),
                        @"media": [entry[@"media"] isKindOfClass:NSDictionary.class] ? entry[@"media"] : @{},
                        @"token": entry[@"token"] ?: @"", @"resumeID": entry[@"resumeID"] ?: @"",
                        @"resumeUpdated": entry[@"resumeUpdated"] ?: @0, @"resume": entry[@"resume"] ?: @0, @"title": entry[@"title"] ?: @"", @"skip": entry[@"skip"] ?: @[]}];
                }
            }
            if (!items.count) {
                NSLog(@"Lampyris mpv: missing playlist metadata (WebKit error %ld)", (long)error.code);
                [items addObject:@{@"url": video}];
            }
            MPVPlayer *player = [[MPVPlayer alloc] initWithItems:items];
            player.webRequest = ^(BOOL stats, NSString *key, void (^done)(NSString *)) {
                Class<LampyrisContentWorld> world = NSClassFromString(@"WKContentWorld");
                if (![Origin(self.server) isEqual:Origin(self.web.URL)] || !world ||
                    ![self.web respondsToSelector:@selector(callAsyncJavaScript:arguments:inFrame:inContentWorld:completionHandler:)]) {
                    done(nil);
                    return;
                }
                NSString *script = stats ? @"return await window.lampyrisTorrentStats(key)" : @"return await window.lampyrisResolveTorBox(key)";
                [self.web callAsyncJavaScript:script arguments:@{@"key":key} inFrame:nil inContentWorld:[world pageWorld]
                    completionHandler:^(id value, NSError *error) { done([value isKindOfClass:NSString.class] ? value : nil); }];
            };
            player.progressHandler = ^(NSString *token, double time, double duration) {
                NSData *payload = [NSJSONSerialization dataWithJSONObject:@[token, @(time), @(duration)] options:0 error:nil];
                NSString *args = [[NSString alloc] initWithData:payload encoding:NSUTF8StringEncoding];
                [self.web evaluateJavaScript:[NSString stringWithFormat:@"window.lampyrisSaveProgress?.(...%@)", args] completionHandler:nil];
            };
            [self presentViewController:player animated:YES completion:nil];
        }
    }];
}

- (void)launchInfuseStream:(NSURL *)video {
    [UIApplication.sharedApplication openURL:video options:@{} completionHandler:^(BOOL opened) {
        if (!opened) [self showMessage:Tr(@"Не удалось открыть Infuse. Проверьте, что он установлен.",
                                           @"Could not open Infuse. Check that it is installed.")];
    }];
}

- (void)refreshLampac:(NSNotification *)notification {
    [self.web evaluateJavaScript:@"window.lampyrisRefreshLibrary?.()" completionHandler:nil];
}

- (BOOL)handleCallback:(NSURL *)url {
    if (![url.scheme.lowercaseString isEqualToString:@"lampyristv"]) return NO;
    NSString *host = url.host.lowercaseString;
    NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
    NSDictionary *launch = [defaults dictionaryForKey:@"infuse.launch"];
    if (![url.lastPathComponent isEqual:launch[@"id"]]) return NO;
    BOOL failed = [host isEqual:@"infusedidfail"];
    if (!failed && ![host isEqual:@"infusedidfinish"]) return NO;
    [defaults removeObjectForKey:@"infuse.launch"];
    if (failed) {
        dispatch_async(dispatch_get_main_queue(), ^{
            [self showMessage:Tr(@"Infuse не смог воспроизвести видео.", @"Infuse could not play the video.")];
        });
        return YES;
    }
    NSString *last = QueryValue(url, @"lastPlayedUrl");
    NSURLComponents *parts = last ? [NSURLComponents componentsWithString:last] : nil;
    parts.user = nil;
    parts.password = nil;
    NSURL *stream = HTTPURL(parts.string);
    NSString *digest = stream ? ResumeKey(stream) : nil;
    NSString *key = digest ? launch[@"items"][digest] : nil;
    NSString *value = QueryValue(url, @"position");
    NSScanner *scanner = value.length ? [NSScanner scannerWithString:value] : nil;
    double time;
    if (key && [scanner scanDouble:&time] && scanner.isAtEnd && isfinite(time) && time >= 0) {
        WritePlaybackProgress(defaults, key, time);
        NSDictionary *item = self.infuseItems[digest];
        if (item[@"token"] && [Origin(self.server) isEqual:Origin(self.web.URL)]) {
            NSData *payload = [NSJSONSerialization dataWithJSONObject:@[item[@"token"], @(time), item[@"duration"] ?: @0] options:0 error:nil];
            NSString *args = [[NSString alloc] initWithData:payload encoding:NSUTF8StringEncoding];
            [self.web evaluateJavaScript:[NSString stringWithFormat:@"window.lampyrisSaveProgress?.(...%@)", args] completionHandler:nil];
        }
        NSLog(@"Lampyris Infuse saved matching playback position");
    }
    self.infuseItems = nil;
    return YES;
}

- (void)webView:(id)webView decidePolicyForNavigationAction:(id<LampyrisNavigationAction>)action
 decisionHandler:(void (^)(LampyrisNavigationPolicy))decisionHandler {
    NSURL *url = action.request.URL;
    NSString *scheme = url.scheme.lowercaseString;
    id<LampyrisFrame> target = action.targetFrame;
    id<LampyrisFrame> source = action.sourceFrame;
    NSString *trustedOrigin = Origin(self.server);
    if ([scheme isEqualToString:@"lampa"] || [scheme isEqualToString:@"infuse"]) {
        decisionHandler(LampyrisCancel);
        if (source.isMainFrame && [trustedOrigin isEqualToString:Origin(source.request.URL)] &&
            [trustedOrigin isEqualToString:Origin(self.web.URL)]) {
            if ([scheme isEqual:@"lampa"] && [url.host.lowercaseString isEqual:@"openkeyboard"]) {
                [self.web evaluateJavaScript:@"window.lampyrisEditKeyboardField?.()" completionHandler:nil];
                return;
            }
            if ([scheme isEqual:@"lampa"] && [url.host.lowercaseString isEqual:@"showadvancedmenu"]) [self showServerSettings];
            else [self openVideo:url];
        }
        return;
    }
    BOOL configuredPage = [trustedOrigin isEqualToString:Origin(url)];
    BOOL webSubframe = target && !target.isMainFrame &&
        (HTTPURL(url.absoluteString) || [url.absoluteString isEqualToString:@"about:blank"] ||
         [scheme isEqualToString:@"blob"]);
    if (target) {
        decisionHandler(configuredPage || webSubframe ? LampyrisAllow : LampyrisCancel);
    } else {
        decisionHandler(LampyrisCancel);
        if (configuredPage && source.isMainFrame) [self.web loadRequest:action.request];
    }
}

- (void)webViewWebContentProcessDidTerminate:(id)webView {
    NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
    if (!self.lastWebRecovery || now - self.lastWebRecovery > 30) {
        self.lastWebRecovery = now;
        [self loadServer];
    } else {
        [self showMessage:Tr(@"Страница Lampa остановилась повторно. Нажмите ▶︎/Ⅱ, чтобы открыть адрес сервера ещё раз.",
                             @"Lampa stopped again. Press Play/Pause to reopen the server address.")];
    }
}

- (void)webView:(id)webView didFinishNavigation:(id)navigation {
    if (self.remoteScript) [self.web evaluateJavaScript:self.remoteScript completionHandler:nil];
}

- (void)webView:(id)webView didFailProvisionalNavigation:(id)navigation withError:(NSError *)error {
    if (error.code == NSURLErrorCancelled || [error.domain isEqualToString:@"WebKitErrorDomain"]) return;
    NSLog(@"Lampyris TV navigation failed (%@ %ld)", error.domain, (long)error.code);
    if (self.presentedViewController || !self.view.window) return;
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Lampyris TV"
                                                                    message:Tr(@"Не удалось загрузить Lampa.", @"Could not load Lampa.")
                                                             preferredStyle:UIAlertControllerStyleAlert];
    __weak TVController *controller = self;
    [alert addAction:[UIAlertAction actionWithTitle:Tr(@"Повторить", @"Retry") style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        [controller loadServer];
    }]];
    [alert addAction:[UIAlertAction actionWithTitle:Tr(@"Изменить адрес", @"Change address") style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        UIViewController *presented = controller.presentedViewController;
        if (presented) {
            [presented dismissViewControllerAnimated:YES completion:^{ [controller showServerSettings]; }];
        } else {
            [controller showServerSettings];
        }
    }]];
    [self presentViewController:alert animated:YES completion:nil];
}

@end

@interface TVSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@property (nonatomic, strong) TVController *controller;
@end

@implementation TVSceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session
      options:(UISceneConnectionOptions *)options {
    if (![scene isKindOfClass:UIWindowScene.class]) return;
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.controller = [TVController new];
    self.window.rootViewController = self.controller;
    [self.window makeKeyAndVisible];
    [self scene:scene openURLContexts:options.URLContexts];
}

- (void)sceneWillResignActive:(UIScene *)scene {
    [self.controller.web evaluateJavaScript:@"window.lampyrisFlushStorage?.()" completionHandler:nil];
}

- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)contexts {
    for (UIOpenURLContext *context in contexts) {
        [self.controller handleCallback:context.URL];
    }
}
@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end

@implementation AppDelegate
@end

int main(int argc, char *argv[]) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass(AppDelegate.class));
    }
}
